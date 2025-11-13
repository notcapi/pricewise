# PriceWise - Análisis de Áreas de Mejora

Análisis exhaustivo realizado el 12 de noviembre de 2025.

---

## 🔴 CRÍTICO - Seguridad

### 1. Vulnerabilidad SSRF (Server-Side Request Forgery)
**Ubicación**: `src/lib/scraper.ts`, `src/lib/search.ts`

**Problema**:
- El sistema acepta URLs arbitrarias sin validación robusta
- `allowedDomainPattern` puede ser manipulado por el usuario
- No hay whitelist estricta de protocolos permitidos

**Impacto**: Un atacante podría hacer requests a servicios internos (localhost, IPs privadas, metadata endpoints)

**Recomendación**:
```typescript
// Validar URLs antes de fetchear
const BLOCKED_HOSTS = ['localhost', '127.0.0.1', '0.0.0.0', '169.254.169.254'];
const ALLOWED_PROTOCOLS = ['http:', 'https:'];

function validateUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (!ALLOWED_PROTOCOLS.includes(parsed.protocol)) return false;
    const hostname = parsed.hostname.toLowerCase();

    // Bloquear IPs privadas
    if (hostname.match(/^(10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.)/)) return false;
    if (BLOCKED_HOSTS.includes(hostname)) return false;

    return true;
  } catch {
    return false;
  }
}
```

### 2. Falta de Rate Limiting
**Ubicación**: `src/app/api/search/route.ts`, `src/lib/jobs.ts`

**Problema**:
- No hay límite de jobs por usuario/IP
- Un atacante puede crear jobs infinitos y agotar memoria
- Sin protección contra DDoS a nivel de API

**Recomendación**:
```typescript
// Implementar con upstash/ratelimit o similar
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

const ratelimit = new Ratelimit({
  redis: Redis.fromEnv(),
  limiter: Ratelimit.slidingWindow(5, "1 h"), // 5 jobs por hora
});

export async function POST(request: NextRequest) {
  const ip = request.ip ?? "127.0.0.1";
  const { success } = await ratelimit.limit(ip);
  if (!success) {
    return NextResponse.json({ error: "Rate limit excedido" }, { status: 429 });
  }
  // ... resto del código
}
```

### 3. Parser de robots.txt Incompleto
**Ubicación**: `src/lib/robots.ts:33-80`

**Problema**:
- Solo respeta `User-agent: *`
- Ignora user-agents específicos y crawl-delay por bot
- No valida formato del robots.txt

**Impacto**: Puede violar políticas específicas de sites que bloquean scrapers

**Recomendación**:
```typescript
// Usar librería robusta como robots-parser
import robotsParser from "robots-parser";

const parseRobots = (content: string, userAgent: string) => {
  const robots = robotsParser(robotsUrl, content);
  return {
    allowed: robots.isAllowed(targetUrl, userAgent),
    crawlDelay: robots.getCrawlDelay(userAgent),
  };
};
```

### 4. Decodificación Base64 sin Límites
**Ubicación**: `src/lib/search.ts:236-274`

**Problema**:
```typescript
const decoded = Buffer.from(normalizedBase64, "base64").toString("utf-8");
```
No valida el tamaño antes de decodificar → DoS con payloads gigantes

**Recomendación**:
```typescript
if (normalizedBase64.length > 10000) continue; // Límite razonable
```

### 5. Inyección en Query de Búsqueda
**Ubicación**: `src/lib/search.ts:65`

**Problema**:
```typescript
url.searchParams.set("q", query); // Sin sanitización
```

**Recomendación**:
```typescript
// Sanitizar query para evitar operadores de búsqueda maliciosos
const sanitizedQuery = query
  .replace(/[<>\"\']/g, '') // Eliminar caracteres peligrosos
  .slice(0, 500); // Limitar longitud
url.searchParams.set("q", sanitizedQuery);
```

---

## 🟠 ALTO - Arquitectura y Escalabilidad

### 6. Jobs en Memoria sin Persistencia
**Ubicación**: `src/lib/jobs.ts:17-19`

**Problema**:
```typescript
#jobs = new Map<string, ScrapeJobSnapshot>();
#emitters = new Map<string, EventEmitter>();
```
- Se pierden todos los jobs al reiniciar
- Memory leak sin límite de jobs antiguos
- No hay TTL para limpieza automática

**Recomendación**:
```typescript
// Opción 1: Redis con TTL
import { Redis } from "ioredis";
const redis = new Redis(process.env.REDIS_URL);

async createJob(options: SearchOptions) {
  const id = randomUUID();
  const job = { /* ... */ };
  await redis.setex(`job:${id}`, 3600, JSON.stringify(job)); // TTL 1h
}

// Opción 2: SQLite con cleanup periódico
setInterval(() => {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000; // 24h
  this.#jobs.forEach((job, id) => {
    if (job.finishedAt && job.finishedAt < cutoff) {
      this.#jobs.delete(id);
      this.#emitters.delete(id);
    }
  });
}, 60 * 60 * 1000); // Cada hora
```

### 7. Sin Paralelización Real
**Ubicación**: `src/lib/jobs.ts:176-211`

**Problema**:
```typescript
for (const [index, candidate] of toProcess.entries()) {
  // Procesamiento secuencial
  const { page } = await scrapePage(...);
  await delay(job.options.waitBetweenMs);
}
```
`PRICEWISE_MAX_CONCURRENT` está definido pero no se usa

**Recomendación**:
```typescript
import pLimit from 'p-limit';

const limit = pLimit(job.options.maxConcurrent || 3);
const domainDelays = new Map<string, number>(); // Rate limit por dominio

const tasks = toProcess.map((candidate, index) =>
  limit(async () => {
    const domain = extractDomain(candidate.url);
    const lastRequest = domainDelays.get(domain) || 0;
    const elapsed = Date.now() - lastRequest;

    if (elapsed < job.options.waitBetweenMs) {
      await delay(job.options.waitBetweenMs - elapsed);
    }

    domainDelays.set(domain, Date.now());
    return await scrapePage(candidate.url, job.options, index);
  })
);

await Promise.allSettled(tasks);
```

### 8. Playwright: Browser por Request
**Ubicación**: `src/lib/scraper.ts:76-102`

**Problema**:
```typescript
const browser = await chromium.launch({ headless });
// ... scraping ...
await browser.close();
```
Lanzar un browser por cada página es extremadamente costoso (1-3s overhead)

**Recomendación**:
```typescript
// Mantener pool de browsers reutilizables
class BrowserPool {
  private browsers: Browser[] = [];
  private maxBrowsers = 3;

  async acquire() {
    if (this.browsers.length < this.maxBrowsers) {
      const browser = await chromium.launch({ headless: true });
      this.browsers.push(browser);
      return browser;
    }
    return this.browsers[Math.floor(Math.random() * this.browsers.length)];
  }

  async cleanup() {
    await Promise.all(this.browsers.map(b => b.close()));
    this.browsers = [];
  }
}

const browserPool = new BrowserPool();
```

### 9. EventEmitter sin Control de Listeners
**Ubicación**: `src/lib/jobs.ts:40`

**Problema**:
```typescript
this.#emitters.get(id)?.setMaxListeners(30); // Número arbitrario
```
No hay lógica para detectar leaks de listeners en desarrollo

**Recomendación**:
```typescript
const emitter = new EventEmitter();
emitter.setMaxListeners(10); // Más conservador

// Monitoreo en desarrollo
if (process.env.NODE_ENV === 'development') {
  emitter.on('newListener', () => {
    const count = emitter.listenerCount('event');
    if (count > 5) {
      console.warn(`⚠️ Posible memory leak: ${count} listeners en job ${id}`);
    }
  });
}
```

---

## 🟡 MEDIO - Performance y Optimización

### 10. Cheerio Carga HTML Completo en Memoria
**Ubicación**: `src/lib/scraper.ts:311`

**Problema**:
```typescript
const $ = load(attempt.html);
```
Para páginas de 5MB+ esto puede causar problemas de memoria

**Recomendación**:
```typescript
// Truncar HTML antes de parsear si es muy grande
const MAX_HTML_SIZE = 2 * 1024 * 1024; // 2MB
const htmlToParse = attempt.html.length > MAX_HTML_SIZE
  ? attempt.html.slice(0, MAX_HTML_SIZE)
  : attempt.html;

const $ = load(htmlToParse);
```

### 11. Múltiples Traversals del DOM
**Ubicación**: `src/lib/scraper.ts:104-127`

**Problema**:
```typescript
const extractHeadings = ($: CheerioAPI) => ({
  h1: $("h1").map(...).get(),
  h2: $("h2").map(...).get(),
  h3: $("h3").map(...).get(),
});
```
Recorre el DOM 3 veces en lugar de una

**Recomendación**:
```typescript
const extractHeadings = ($: CheerioAPI) => {
  const headings = { h1: [], h2: [], h3: [] };

  $("h1, h2, h3").each((_, el) => {
    const tagName = el.tagName.toLowerCase();
    const text = $(el).text().trim();
    if (text) {
      headings[tagName].push(text);
    }
  });

  return {
    h1: headings.h1.slice(0, 5),
    h2: headings.h2.slice(0, 8),
    h3: headings.h3.slice(0, 10),
  };
};
```

### 12. Cache de robots.txt sin LRU
**Ubicación**: `src/lib/robots.ts:10-11`

**Problema**:
```typescript
const robotsCache = new Map<string, RobotsDirectives>();
```
Sin límite de tamaño → puede crecer indefinidamente si se scrapea muchos dominios

**Recomendación**:
```typescript
import { LRUCache } from 'lru-cache';

const robotsCache = new LRUCache<string, RobotsDirectives>({
  max: 500, // Máximo 500 dominios
  ttl: CACHE_TTL,
  updateAgeOnGet: true,
});
```

### 13. Re-renders Excesivos en ResultsView
**Ubicación**: `src/components/results-view.tsx:108-111`

**Problema**:
```typescript
const products = useMemo(
  () => flagBestPrices(extractProductsFromResults(results)),
  [results],
);
```
`flagBestPrices` se ejecuta en cada cambio de `results`, que puede ser cada 1-2 segundos

**Recomendación**:
```typescript
// Usar debounce o throttle
import { useMemo } from 'react';
import debounce from 'lodash/debounce';

const [debouncedResults, setDebouncedResults] = useState(results);

useEffect(() => {
  const handler = debounce(() => setDebouncedResults(results), 500);
  handler();
  return () => handler.cancel();
}, [results]);

const products = useMemo(
  () => flagBestPrices(extractProductsFromResults(debouncedResults)),
  [debouncedResults],
);
```

---

## 🟢 BAJO - Calidad de Código y Mantenibilidad

### 14. Sin Tests Unitarios
**Problema**: No hay archivos `.test.ts` o `.spec.ts` en `src/`

**Recomendación**:
```bash
# Instalar Vitest
npm install -D vitest @testing-library/react @testing-library/jest-dom

# Ejemplo: src/lib/pricewise/__tests__/normalizer.test.ts
import { describe, it, expect } from 'vitest';
import { normalizeProductFromDom } from '../normalizer';
import { load } from 'cheerio';

describe('normalizeProductFromDom', () => {
  it('extrae precio desde JSON-LD', () => {
    const html = `
      <script type="application/ld+json">
        {"@type": "Product", "name": "Test", "offers": {"price": 19.99}}
      </script>
    `;
    const $ = load(html);
    const product = normalizeProductFromDom({
      $,
      resolvedUrl: 'https://test.com',
      domain: 'test.com',
      fallbackName: 'Fallback',
      market: 'es',
      defaultCurrency: 'EUR',
    });

    expect(product?.price).toBe(19.99);
  });
});
```

### 15. Funciones Demasiado Largas
**Ubicación**: `src/lib/jobs.ts:78-264` (187 líneas)

**Problema**: `#runJob` mezcla lógica de negocio, logging, y control de flujo

**Recomendación**:
```typescript
async #runJob(jobId: string) {
  const job = this.#jobs.get(jobId);
  if (!job) return;

  try {
    await this.#setupJob(job);
    const candidates = await this.#fetchCandidates(job);
    await this.#processCandidates(job, candidates);
    await this.#completeJob(job);
  } catch (error) {
    await this.#failJob(job, error);
  }
}

async #processCandidates(job: ScrapeJobSnapshot, candidates: SearchCandidate[]) {
  // Lógica extraída y más legible
}
```

### 16. Magic Numbers sin Constantes
**Ubicación**: Múltiples archivos

**Ejemplos**:
- `src/lib/scraper.ts:94`: `await delay(2000);`
- `src/hooks/use-scrape-job.ts:13`: `const MAX_LOGS = 200;`
- `src/lib/robots.ts:11`: `const CACHE_TTL = 1000 * 60 * 15;`

**Recomendación**:
```typescript
// src/lib/constants.ts
export const SCRAPER_CONFIG = {
  PLAYWRIGHT_WAIT_MS: 2000,
  MAX_LOGS_DISPLAYED: 200,
  ROBOTS_CACHE_TTL_MS: 15 * 60 * 1000,
  DEFAULT_REQUEST_DELAY_MS: 1200,
  MAX_HTML_SIZE_BYTES: 2 * 1024 * 1024,
} as const;
```

### 17. Types Dispersos
**Problema**: Types en `src/lib/types.ts`, `src/lib/pricewise/types.ts`, y archivos individuales

**Recomendación**:
```
src/types/
  ├── api.ts          # Request/Response types
  ├── jobs.ts         # Job-related types
  ├── products.ts     # Product & export types
  └── index.ts        # Re-exports
```

### 18. Mezcla de Español e Inglés
**Ubicación**: Todo el codebase

**Ejemplos**:
- Variables: `resenas`, `valoraciones` (ES) vs `productName`, `price` (EN)
- Mensajes de log: Español
- Comentarios: Español
- Nombres de funciones: Inglés

**Recomendación**: Decidir un idioma consistente (preferiblemente inglés para código, español para UI)

---

## 🔵 MEJORAS UX/UI

### 19. Sin Cancelación de Jobs
**Ubicación**: `src/hooks/use-scrape-job.ts`

**Problema**: Una vez iniciado un job, no se puede cancelar desde la UI

**Recomendación**:
```typescript
// En JobManager
cancelJob(jobId: string) {
  const job = this.#jobs.get(jobId);
  if (!job || job.status !== 'running') return;

  job.status = 'cancelled';
  this.emit(jobId, { type: 'status', payload: { status: 'cancelled' } });
}

// En UI
<Button onClick={() => cancelJob(jobId)} variant="destructive">
  Cancelar scraping
</Button>
```

### 20. Tabla sin Paginación
**Ubicación**: `src/components/pricewise/price-comparison-table.tsx`

**Problema**: Con 100+ productos, la tabla se vuelve lenta e inmanejable

**Recomendación**:
```typescript
import { useState } from 'react';

const ITEMS_PER_PAGE = 20;

export function PriceComparisonTable({ products, ... }) {
  const [page, setPage] = useState(0);
  const start = page * ITEMS_PER_PAGE;
  const paginatedProducts = products.slice(start, start + ITEMS_PER_PAGE);

  return (
    <>
      <Table>
        {/* ... renderizar paginatedProducts */}
      </Table>
      <Pagination
        currentPage={page}
        totalPages={Math.ceil(products.length / ITEMS_PER_PAGE)}
        onChange={setPage}
      />
    </>
  );
}
```

### 21. Validación de Formulario Débil
**Ubicación**: `src/components/search-form.tsx`

**Problema**:
```typescript
<Input
  required
  minLength={3}
/>
```
Solo validación HTML5 nativa, sin feedback visual

**Recomendación**:
```typescript
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { searchSchema } from '@/lib/schemas';

const { register, handleSubmit, formState: { errors } } = useForm({
  resolver: zodResolver(searchSchema),
});

// Mostrar errores específicos
{errors.query && <p className="text-red-500">{errors.query.message}</p>}
```

### 22. Logs sin Filtros
**Ubicación**: `src/components/results-view.tsx:466-496`

**Problema**: Todos los logs se muestran sin capacidad de filtrar por nivel (info/warn/error)

**Recomendación**:
```typescript
const [logLevel, setLogLevel] = useState<'all' | 'info' | 'warn' | 'error'>('all');

const filteredLogs = useMemo(() => {
  if (logLevel === 'all') return logs;
  return logs.filter(log => log.level === logLevel);
}, [logs, logLevel]);

// Botones de filtro
<div className="flex gap-2 mb-2">
  <Button size="sm" variant={logLevel === 'all' ? 'default' : 'outline'}
    onClick={() => setLogLevel('all')}>
    Todos ({logs.length})
  </Button>
  <Button size="sm" variant={logLevel === 'error' ? 'destructive' : 'outline'}
    onClick={() => setLogLevel('error')}>
    Errores ({logs.filter(l => l.level === 'error').length})
  </Button>
</div>
```

---

## 🛠️ DEUDA TÉCNICA

### 23. Configuración de Playwright sin Verificar
**Ubicación**: `src/lib/scraper.ts:82`

**Problema**: Si Playwright no está instalado, falla silenciosamente

**Recomendación**:
```typescript
// Al iniciar la app, verificar instalación
import { chromium } from 'playwright';

async function checkPlaywrightInstalled() {
  try {
    const browser = await chromium.launch({ headless: true });
    await browser.close();
    return true;
  } catch (error) {
    console.error('❌ Playwright no está instalado. Ejecuta: npx playwright install');
    return false;
  }
}

// Guardar estado y mostrar warning en UI si no está disponible
```

### 24. Variables de Entorno sin Validación
**Ubicación**: Inicio de la app

**Problema**: No hay validación de `.env` al arrancar

**Recomendación**:
```typescript
// src/lib/env.ts
import { z } from 'zod';

const envSchema = z.object({
  PRICEWISE_DB_URL: z.string().default('file:./pricewise.db'),
  PRICEWISE_REQUEST_DELAY_MS: z.coerce.number().int().min(0).default(800),
  PRICEWISE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(15000),
  PRICEWISE_MAX_CONCURRENT: z.coerce.number().int().min(1).max(10).default(3),
});

export const env = envSchema.parse(process.env);

// Usar en lugar de process.env directo
import { env } from '@/lib/env';
const delay = env.PRICEWISE_REQUEST_DELAY_MS;
```

### 25. Sin Health Check Endpoint
**Ubicación**: N/A (no existe)

**Recomendación**:
```typescript
// src/app/api/health/route.ts
export async function GET() {
  const checks = {
    status: 'healthy',
    timestamp: new Date().toISOString(),
    playwright: await checkPlaywright(),
    activeJobs: jobManager.getActiveJobCount(),
  };

  return NextResponse.json(checks);
}
```

---

## 📊 PRIORIZACIÓN

### Implementar Inmediatamente (Semana 1)
1. ✅ SSRF validation (#1)
2. ✅ Rate limiting básico (#2)
3. ✅ Job TTL y cleanup (#6)
4. ✅ Validación de env vars (#24)

### Implementar Pronto (Semana 2-3)
5. ✅ Browser pool para Playwright (#8)
6. ✅ Paralelización real (#7)
7. ✅ Tests unitarios core (#14)
8. ✅ Cancelación de jobs (#19)

### Mejoras Continuas (Mes 1-2)
9. ✅ Refactoring de funciones largas (#15)
10. ✅ Constantes y configuración (#16)
11. ✅ Paginación en tabla (#20)
12. ✅ Health check endpoint (#25)

### Futuro (Backlog)
13. ⏳ Migrar a base de datos real (SQLite/PostgreSQL)
14. ⏳ Sistema de alertas de precio
15. ⏳ Dashboard de analytics
16. ⏳ API pública con autenticación

---

## 📈 MÉTRICAS DE ÉXITO

Después de implementar las mejoras críticas y altas:

- **Performance**: Scraping 10 URLs debe tomar <30s (actualmente ~60-90s secuencial)
- **Seguridad**: 0 vulnerabilidades críticas en auditoría de seguridad
- **Estabilidad**: 0 memory leaks después de 100 jobs consecutivos
- **Cobertura**: >80% test coverage en lógica de negocio core
- **UX**: Tiempo de respuesta de UI <100ms para interacciones comunes

---

## 🔗 RECURSOS ADICIONALES

- [OWASP Web Security Testing Guide](https://owasp.org/www-project-web-security-testing-guide/)
- [Node.js Best Practices](https://github.com/goldbergyoni/nodebestpractices)
- [React Performance Optimization](https://react.dev/learn/render-and-commit)
- [Playwright Best Practices](https://playwright.dev/docs/best-practices)
