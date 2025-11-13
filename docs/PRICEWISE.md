# PriceWise · Guía funcional y técnica

## Arquitectura

- `app/`
  - `api/search` — crea jobs con las opciones saneadas por Zod.
  - `api/progress` — SSE para progreso, resultados incrementales y logs.
  - `api/pricewise/export` — empaqueta resultados en CSV/JSON/Excel.
- `components/pricewise/`
  - `price-comparison-table.tsx` — tabla ordenable (precio, tienda, valoración).
  - `price-history-chart.tsx` — histórico usando `react-chartjs-2`.
  - `export-modal.tsx` — modal shadcn con estados de exportación.
- `hooks/use-scrape-job.ts` — orquesta scraping, SSE, toasts y descargas.
- `lib/pricewise/`
  - `normalizer.ts` — extrae y normaliza datos Product/Offer (JSON-LD, meta tags, heurísticas).
  - `transform.ts` — agrupa, bandera mejor precio y genera filas de exportación.
  - `types.ts` — contratos compartidos (`PricewiseProduct`, `PriceObservation`, `ExportFormat`).
  - `markets.ts` — definición de mercados soportados (dominios por país, moneda e idioma).
- `lib/export/`
  - `csv.ts` (`csv-stringify/sync`).
  - `excel.ts` (`exceljs` con formatos y autoajuste).
  - `json.ts` (JSON legible con indentado).

## Flujo de datos

1. `useScrapeJob` lanza `POST /api/search` y abre SSE contra `/api/progress`.
2. `lib/scraper.ts` respeta `robots.txt`, alterna user-agent y recoge HTML/Playwright.
3. `normalizeProductFromDom` detecta nombre, precio, moneda, stock, rating y peso.
4. `flagBestPrices` agrega productos similares y marca el mejor precio por SKU normalizado.
5. En UI, `ResultsView` muestra comparativa, detalle y gráfico histórico.
6. `POST /api/pricewise/export` empaqueta los datos persistidos en memoria del job manager.

## Mercados soportados

- **España (EUR)** — dominios principales: `amazon.es`, `pccomponentes.com`, `elcorteingles.es`, `carrefour.es`, `mediamarkt.es`, `sprinter.es`, `druni.es`.
- **México (MXN)** — dominios principales: `amazon.com.mx`, `mercadolibre.com.mx`, `liverpool.com.mx`, `soriana.com`, `sams.com.mx`, `costco.com.mx`.
- **Estados Unidos (USD)** — dominios principales: `amazon.com`, `walmart.com`, `target.com`, `bestbuy.com`, `costco.com`, `bhphotovideo.com`.

El selector de mercado en la UI ajusta automáticamente:

- Idioma/locale de DuckDuckGo (`kl`) y cabeceras `Accept-Language`.
- Lista blanca de dominios durante la metabúsqueda y scraping.
- Moneda por defecto en la normalización y exportación (si el sitio no la provee).
- Etiquetas en las exportaciones (`Mercado` + moneda asociada).

## Formatos de exportación

- **CSV** — columnas: `Producto, Marca, Peso (g), Tienda, Precio, Moneda, Disponibilidad, Valoraciones, Reseñas, Última actualización, URL`.
- **CSV** — columnas: `Producto, Marca, Peso (g), Tienda, Mercado, Precio, Moneda, Disponibilidad, Valoraciones, Reseñas, Última actualización, URL`.
- **JSON** — arreglo ordenado con las mismas claves (identificador interno omitido).
- **Excel (.xlsx)** — hoja `PriceWise Results`, cabeceras con estilo, autoajuste de columnas y resaltado verde (`best price`).

Ejemplo JSON (fragmento):

```json
[
  {
    "Producto": "Creatina Monohidratada 1kg",
    "Marca": "Optimum Nutrition",
    "Peso (g)": 1000,
    "Tienda": "amazon.es",
    "Mercado": "España (EUR)",
    "Precio": 24.99,
    "Moneda": "EUR",
    "Disponibilidad": "En stock",
    "Valoraciones": 4.7,
    "Reseñas": 1530,
    "Última actualización": "2025-01-11T09:32:10.000Z",
    "URL": "https://www.amazon.es/..."
  }
]
```

## Configuración `.env`

```bash
PRICEWISE_DB_URL="file:./pricewise.db"          # Ruta SQLite/Prisma
PRICEWISE_REQUEST_DELAY_MS=800                   # Retraso base entre solicitudes
PRICEWISE_TIMEOUT_MS=15000                       # Timeout de scraping en ms
PRICEWISE_MAX_CONCURRENT=3                       # Paralelismo máximo por job
STRIPE_PUBLIC_KEY=""                            # Placeholder pagos/freemium
STRIPE_SECRET_KEY=""                            # Placeholder pagos/freemium
```

- Ajusta `PRICEWISE_REQUEST_DELAY_MS` y `MAX_CONCURRENT` según límites del retailer.
- Para persistencia real, conecta Prisma/better-sqlite3 con `PRICEWISE_DB_URL`.

## Añadir nuevos adaptadores

Los adaptadores viven en `lib/pricewise`. Crea un módulo que normalice estructuras específicas y fusiónalo en `normalizer.ts`.

```ts
// lib/pricewise/adapters/decathlon.ts
import type { CheerioAPI } from "cheerio";
import type { PricewiseProduct } from "../types";

export function parseDecathlon($: CheerioAPI): Partial<PricewiseProduct> | null {
  const script = $("script#__NEXT_DATA__").html();
  if (!script) return null;
  const data = JSON.parse(script);
  const product = data?.props?.pageProps?.product;
  if (!product) return null;
  return {
    productName: product.label,
    brand: product.brand?.label ?? null,
    price: Number(product.offer?.price?.value ?? 0),
    currency: product.offer?.price?.currency ?? "EUR",
    availability: product.offer?.availability?.label ?? null,
  };
}
```

Integra el adaptador en `normalizeProductFromDom`:

```ts
import { parseDecathlon } from "./adapters/decathlon";

const decathlon = parseDecathlon($);
if (decathlon) {
  return {
    ...baseProduct,
    ...decathlon,
  };
}
```

Recuerda extender los tests/manual QA para garantizar valores numéricos limpios y currency consistente.

## Alertas y roadmap sugerido

- Guardar `PriceObservation` en SQLite para series históricas reales.
- Configurar alertas (`price_alerts` table) con umbral y canal (email/webhook).
- Conectar `STRIPE_*` para monetizar acceso premium.
- Añadir filtros por moneda y normalizador multi-divisa.
