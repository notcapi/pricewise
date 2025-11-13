export const MARKET_CODES = ["es", "mx", "us"] as const;

export type PricewiseMarketCode = typeof MARKET_CODES[number];

type MarketConfig = {
  code: PricewiseMarketCode;
  label: string;
  currency: string;
  acceptLanguage: string;
  duckLocale: string;
  domainWhitelist: string[];
  allowedTLDs: string[]; // Extensiones de dominio permitidas para este mercado
};

export const MARKETS: Record<PricewiseMarketCode, MarketConfig> = {
  es: {
    code: "es",
    label: "España",
    currency: "EUR",
    acceptLanguage: "es-ES,es;q=0.9,en;q=0.6",
    duckLocale: "es-es",
    domainWhitelist: [
      "amazon.es",
      "pccomponentes.com",
      "carrefour.es",
      "elcorteingles.es",
      "mediamarkt.es",
      "sprinter.es",
      "druni.es",
    ],
    allowedTLDs: [".es", ".com", ".net", ".org", ".eu"],
  },
  mx: {
    code: "mx",
    label: "México",
    currency: "MXN",
    acceptLanguage: "es-MX,es;q=0.9,en;q=0.6",
    duckLocale: "es-mx",
    domainWhitelist: [
      "amazon.com.mx",
      "mercadolibre.com.mx",
      "liverpool.com.mx",
      "soriana.com",
      "sams.com.mx",
      "costco.com.mx",
    ],
    allowedTLDs: [".mx", ".com.mx", ".com", ".net", ".org"],
  },
  us: {
    code: "us",
    label: "Estados Unidos",
    currency: "USD",
    acceptLanguage: "en-US,en;q=0.9",
    duckLocale: "us-en",
    domainWhitelist: [
      "amazon.com",
      "walmart.com",
      "target.com",
      "bestbuy.com",
      "costco.com",
      "bhphotovideo.com",
    ],
    allowedTLDs: [".com", ".net", ".org", ".us"],
  },
};

export const DEFAULT_MARKET: PricewiseMarketCode = "es";

export const MARKET_OPTIONS = (Object.values(MARKETS) satisfies MarketConfig[]).map(
  (market) => ({
    value: market.code,
    label: `${market.label} · ${market.currency}`,
  }),
);

export function resolveMarket(code: PricewiseMarketCode | string | undefined): MarketConfig {
  if (!code) return MARKETS[DEFAULT_MARKET];
  const normalized = code.toLowerCase() as PricewiseMarketCode;
  return MARKETS[normalized] ?? MARKETS[DEFAULT_MARKET];
}
