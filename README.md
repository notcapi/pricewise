# PriceWise

Aplicación Next.js para inteligencia de precios: metabúsqueda responsable, scraping con Playwright/Cheerio, normalización de fichas y comparador visual con exportaciones a CSV, JSON y Excel. Permite seleccionar el país objetivo (ES, MX, US) para limitar dominios, idioma y moneda durante el scraping.

## Scripts

- `npm run dev` — arranca la API y la UI con Turbopack.
- `npm run build` — genera el bundle optimizado.
- `npm run start` — sirve la build en modo producción.
- `npm run lint` — ejecuta eslint con la configuración del proyecto.

## Configuración inicial

1. Clona este repositorio y duplica el archivo `.env.example` a `.env.local` ajustando credenciales y límites.
2. Lanza `npm install` para resolver dependencias (Playwright, exceljs, chart.js, etc.).
3. Si necesitas scraping con JavaScript dinámico, instala los binarios de Playwright con `npx playwright install`.
4. Ejecuta `npm run dev` y abre `http://localhost:3000`.

## Estructura relevante

- `src/app` — rutas App Router (API de búsqueda, progreso SSE y exportación).
- `src/components/pricewise` — UI especializada (tabla comparativa, modal de exportación, gráfico histórico).
- `src/hooks/use-scrape-job.ts` — control del ciclo de vida del scraping y exportaciones.
- `src/lib/pricewise` — normalización de productos, tipos y utilidades de export.
- `src/lib/export` — generadores CSV/JSON/Excel.
- `src/lib/pricewise/markets.ts` — mercados soportados (dominios, idioma y moneda).
- `docs/PRICEWISE.md` — documentación funcional y técnica extendida.

## Exportaciones

- UI: botón «Exportar» abre un modal con los formatos `csv`, `json` y `excel`.
- API: `POST /api/pricewise/export` con body `{ jobId, format }` devuelve el archivo solicitado.
- Excel utiliza `exceljs` para aplicar formato, autoajuste de columnas y destacar el mejor precio por producto.

## Notas legales

PriceWise respeta `robots.txt`, rota user-agents y permite fijar demoras entre peticiones. Usa esta herramienta solo con fines educativos/internos y valida los términos de servicio de cada e-commerce antes de automatizar.

Para detalles adicionales (mercados soportados, estructura de base de datos, adaptadores y guías de exportación) consulta `docs/PRICEWISE.md`.
