import { resolveMarket } from "@/lib/pricewise/markets";
import { type ScrapedPage } from "@/lib/types";

import type { PricewiseProduct, ProductExportRow } from "./types";

const groupByNormalizedName = (products: PricewiseProduct[]) => {
  const groups = new Map<string, PricewiseProduct[]>();
  for (const product of products) {
    const bucket = groups.get(product.normalizedName) ?? [];
    bucket.push(product);
    groups.set(product.normalizedName, bucket);
  }
  return groups;
};

export const extractProductsFromResults = (
  results: ScrapedPage[],
): PricewiseProduct[] => {
  const seen = new Set<string>();
  const products: PricewiseProduct[] = [];
  for (const page of results) {
    if (!page.product) continue;
    if (seen.has(page.product.id)) continue;
    seen.add(page.product.id);
    products.push(page.product);
  }
  return products;
};

export const flagBestPrices = (
  products: PricewiseProduct[],
): PricewiseProduct[] => {
  const groups = groupByNormalizedName(products);
  const next: PricewiseProduct[] = [];
  for (const product of products) {
    next.push({ ...product, bestPrice: false });
  }

  for (const group of groups.values()) {
    const byCurrency = new Map<string | null, PricewiseProduct[]>();
    group.forEach((product) => {
      const currencyKey = product.currency ?? null;
      const entry = byCurrency.get(currencyKey) ?? [];
      entry.push(product);
      byCurrency.set(currencyKey, entry);
    });

    for (const bucket of byCurrency.values()) {
      const priced = bucket.filter((item) => typeof item.price === "number" && item.price !== null);
      if (!priced.length) continue;
      const best = priced.reduce((acc, item) => {
        if (acc.price === null) return item;
        if (item.price === null) return acc;
        return item.price < acc.price ? item : acc;
      }, priced[0]);
      const index = next.findIndex((item) => item.id === best.id);
      if (index >= 0) {
        next[index] = { ...next[index], bestPrice: true };
      }
    }
  }

  return next;
};

export const buildExportRows = (
  products: PricewiseProduct[],
): ProductExportRow[] =>
  products.map((product) => {
    const market = resolveMarket(product.market);

    return {
      id: product.id,
      producto: product.productName,
      marca: product.brand ?? "",
      pesoGramos: product.weightGrams,
      tienda: product.store,
      mercado: `${market.label} (${market.currency})`,
      precio: product.price,
      moneda: product.currency,
      disponibilidad: product.availability,
      valoraciones: product.rating,
      resenas: product.reviewCount,
      ultimaActualizacion: product.lastUpdated,
      url: product.url,
    } satisfies ProductExportRow;
  });
