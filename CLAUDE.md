# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

PriceWise is a Next.js 15 price intelligence application that performs responsible meta-search and web scraping to compare product prices across multiple retailers. Uses Playwright for JavaScript-heavy sites and Cheerio for static HTML parsing. Supports multi-market operation (Spain/EUR, Mexico/MXN, USA/USD) with domain filtering, currency normalization, and export to CSV/JSON/Excel formats.

## Essential Commands

```bash
# Development
npm run dev              # Start dev server with Turbopack on http://localhost:3000
npm run build            # Build optimized production bundle with Turbopack
npm start                # Serve production build
npm run lint             # Run ESLint

# Playwright setup (required for JS-heavy sites)
npx playwright install   # Install browser binaries if using headless scraping
```

## Architecture Overview

### Core Flow (src/lib/)

1. **Job Management** (`jobs.ts`): Singleton JobManager creates scraping jobs, orchestrates execution, emits SSE events
   - In-memory job storage using Map
   - EventEmitter-based pub/sub for real-time updates
   - Sequential processing with configurable delays between requests

2. **Meta-Search** (`search.ts`): Queries DuckDuckGo with market-specific locale/language
   - Filters results by market domain whitelist (see `markets.ts`)
   - Returns candidate URLs for scraping

3. **Scraping** (`scraper.ts`): Two-tier fetching strategy
   - Primary: Node.js fetch with rotated user-agents
   - Fallback: Playwright headless browser for dynamic content
   - Respects robots.txt via `robots.ts`
   - Extracts structured data + headings/paragraphs/links

4. **Product Normalization** (`pricewise/normalizer.ts`): Parses JSON-LD structured data
   - Extracts Product/Offer schemas
   - Fallback meta tag extraction for price/currency
   - Weight parsing from product names or additionalProperty fields
   - Generates SHA1 product IDs from `normalizedName:domain:url`

5. **Market Configuration** (`pricewise/markets.ts`): Multi-region support
   - Domain whitelists per market (ES/MX/US)
   - Currency and locale settings
   - DuckDuckGo region parameter (`kl`)

### API Routes (src/app/api/)

- `POST /api/search`: Validates search options with Zod, creates job, returns `jobId`
- `GET /api/progress?jobId=X`: Server-Sent Events stream for job status, logs, incremental results
- `POST /api/pricewise/export`: Generates CSV/JSON/Excel from job results using `lib/export/`

### React Integration (src/hooks/)

- `useScrapeJob.ts`: Client-side job lifecycle manager
  - Starts jobs via `/api/search`
  - Subscribes to SSE stream from `/api/progress`
  - Handles export downloads (CSV/JSON/Excel)
  - Manages toast notifications and loading states

### UI Components (src/components/pricewise/)

- `price-comparison-table.tsx`: Sortable table with best price highlighting
- `price-history-chart.tsx`: Chart.js visualization of price trends
- `export-modal.tsx`: Radix UI dialog for format selection

## Key Technical Patterns

### SSE Event Protocol

Jobs emit typed events through EventEmitter → API route sends as SSE:

- `full`: Complete job snapshot (initial connection)
- `log`: Individual log entry (info/warn/error)
- `progress`: Counters update (processed/succeeded/skipped/failed)
- `result`: Single scraped page with product data
- `status`: Job state change (pending/running/completed/failed)

### Product Normalization Strategy

1. Parse all `<script type="application/ld+json">` tags
2. Flatten nested JSON-LD (handle `@graph`)
3. Find nodes with `@type` containing "Product" or "Offer"
4. Extract structured fields (name, price, brand, availability, rating)
5. Fallback to meta tags if JSON-LD missing
6. Generate stable ID: `sha1(slugified-name:domain:url)`

### Market-Aware Scraping

When user selects market (e.g., "España"):

- Meta-search filters results to only `domainWhitelist` from `MARKETS.es`
- Sets `Accept-Language: es-ES,es;q=0.9` header
- Uses `duckLocale: "es-es"` in search params
- Defaults `defaultCurrency: "EUR"` if site doesn't provide currency
- Export labels include market name (e.g., "Mercado: España (EUR)")

## Environment Variables (.env.local)

```bash
PRICEWISE_DB_URL="file:./pricewise.db"          # SQLite path (currently unused, in-memory only)
PRICEWISE_REQUEST_DELAY_MS=800                   # Base delay between scraping requests
PRICEWISE_TIMEOUT_MS=15000                       # Request timeout
PRICEWISE_MAX_CONCURRENT=3                       # Max parallel scrapes (demo uses sequential)
STRIPE_PUBLIC_KEY=""                             # Placeholder for future monetization
STRIPE_SECRET_KEY=""                             # Placeholder for future monetization
```

## Tech Stack Specifics

- **Next.js 15** with App Router (not Pages Router)
- **React 19** with server/client component split
- **Tailwind CSS v4** + PostCSS (new Tailwind architecture)
- **Radix UI** for accessible primitives (Dialog, Toast, Tabs, etc.)
- **Zustand** for client state (if used beyond React state)
- **Zod** for runtime validation (API request schemas)
- **Playwright** for headless browsing (optional, requires `npx playwright install`)
- **Cheerio** for HTML parsing
- **ExcelJS** for .xlsx generation with formatting

## Adding New Store Adapters

To support a new retailer with custom data extraction:

1. Create adapter in `src/lib/pricewise/adapters/{storeName}.ts`
2. Export function: `parse{StoreName}($: CheerioAPI): Partial<PricewiseProduct> | null`
3. Import and call in `normalizeProductFromDom` before generic fallback
4. Handle store-specific JSON structures (e.g., `__NEXT_DATA__`, custom `<script>` tags)

Example structure:
```ts
export function parseAmazon($: CheerioAPI): Partial<PricewiseProduct> | null {
  const featureData = $("#feature-bullets").text();
  // ... custom extraction logic
  return { productName, price, currency, weightGrams };
}
```

## Legal Compliance Notes

- Always respects `robots.txt` (`src/lib/robots.ts`)
- Rotates user-agents to avoid aggressive bot detection
- Configurable delays between requests
- Domain whitelisting prevents accidental broad scraping
- Educational/internal use only — validate ToS before production deployment

## Export Formats

All exports include columns: Producto, Marca, Peso (g), Tienda, Mercado, Precio, Moneda, Disponibilidad, Valoraciones, Reseñas, Última actualización, URL

- **CSV**: UTF-8 with BOM, comma-separated
- **JSON**: Pretty-printed array of objects
- **Excel**: Formatted headers, auto-width columns, green highlight for best prices per product

## Common Development Patterns

When implementing new features:

1. Update Zod schema in API route if adding search parameters
2. Extend `SearchOptions` type in `src/lib/types.ts`
3. Update `JobManager#runJob` to handle new options
4. Add UI controls in `src/components/search-form.tsx`
5. Update `useScrapeJob` hook if new client logic needed
6. Maintain SSE event contract (don't break existing event types)

## Known Limitations

- Jobs stored in-memory only (restart clears state)
- No persistent price history database (SQLite integration stubbed)
- Sequential scraping only (PRICEWISE_MAX_CONCURRENT unused)
- Depth parameter accepted but not implemented (would require recursive link following)
