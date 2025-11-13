import { createHash } from "node:crypto";

import type { CheerioAPI } from "cheerio";
import dayjs from "dayjs";

import { sanitizeText } from "@/lib/utils";

import type { PricewiseMarketCode } from "./markets";
import type { PriceObservation, PricewiseProduct } from "./types";

const PRODUCT_KEYWORDS = ["product", "offer"];

const AVAILABILITY_LABELS: Record<string, string> = {
  instock: "En stock",
  preorder: "Preventa",
  outofstock: "Sin stock",
  soldout: "Agotado",
  discontinued: "Descontinuado",
  limitedavailability: "Disponibilidad limitada",
};

const slugify = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const toNumber = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const normalised = value.replace(/[^\d.,-]/g, "").replace(",", ".");
    const parsed = Number.parseFloat(normalised);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

const parseWeight = (value: unknown, fallbackText?: string): number | null => {
  const direct = toNumber(value);
  if (direct) {
    return direct;
  }
  const source = typeof value === "string" ? value : fallbackText ?? "";
  if (!source) return null;
  const match = source
    .toLowerCase()
    .match(/(\d+(?:[\.,]\d+)?)\s?(kg|g|gr|gramos?|l|ml)/);
  if (!match) return null;
  const amount = Number.parseFloat(match[1].replace(",", "."));
  const unit = match[2];
  if (["kg", "l"].includes(unit)) {
    return Math.round(amount * 1000);
  }
  if (unit === "ml") {
    return Math.round(amount);
  }
  return Math.round(amount);
};

const cleanAvailability = (value: unknown): string | null => {
  if (!value) return null;
  if (typeof value === "string") {
    const normalised = value.toLowerCase().split("/").pop() ?? value;
    return (
      AVAILABILITY_LABELS[normalised as keyof typeof AVAILABILITY_LABELS] ??
      sanitizeText(value)
    );
  }
  if (Array.isArray(value)) {
    return cleanAvailability(value[0]);
  }
  if (typeof value === "object" && "name" in (value as Record<string, unknown>)) {
    return cleanAvailability((value as { name?: string }).name ?? null);
  }
  return null;
};

const normaliseBrand = (value: unknown): string | null => {
  if (!value) return null;
  if (typeof value === "string") return sanitizeText(value);
  if (Array.isArray(value)) return normaliseBrand(value[0]);
  if (typeof value === "object" && value) {
    const maybeName = (value as { name?: string }).name;
    return maybeName ? sanitizeText(String(maybeName)) : null;
  }
  return null;
};

type JsonLdNode = Record<string, unknown>;

const flattenJsonLd = (node: unknown): JsonLdNode[] => {
  if (!node) return [];
  if (Array.isArray(node)) {
    return node.flatMap((item) => flattenJsonLd(item));
  }
  if (typeof node === "object") {
    const obj = node as JsonLdNode;
    if ("@graph" in obj) {
      return flattenJsonLd(obj["@graph"]);
    }
    const nested = Object.values(obj).flatMap((value) => flattenJsonLd(value));
    return [obj, ...nested];
  }
  return [];
};

const pickProductNode = (jsonNodes: JsonLdNode[]): JsonLdNode | null => {
  for (const node of jsonNodes) {
    if (!node || typeof node !== "object") continue;
    const type = (node as { ["@type"]?: unknown })["@type"];
    if (!type) continue;
    if (Array.isArray(type)) {
      const found = type.some((entry) =>
        typeof entry === "string"
          ? PRODUCT_KEYWORDS.some((keyword) =>
            entry.toLowerCase().includes(keyword),
          )
          : false,
      );
      if (found) {
        return node as Record<string, unknown>;
      }
    } else if (
      typeof type === "string" &&
      PRODUCT_KEYWORDS.some((keyword) => type.toLowerCase().includes(keyword))
    ) {
      return node as Record<string, unknown>;
    }
  }
  return null;
};

const readJsonLd = ($: CheerioAPI): Record<string, unknown> | null => {
  const nodes: JsonLdNode[] = [];
  $("script[type='application/ld+json']").each((_idx, element) => {
    const raw = $(element).contents().text();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw.trim());
      nodes.push(...flattenJsonLd(parsed));
    } catch {
      // ignore invalid JSON-LD chunks
    }
  });
  return pickProductNode(nodes);
};

const pickOffer = (value: unknown): Record<string, unknown> | null => {
  if (!value) return null;
  if (Array.isArray(value)) {
    return pickOffer(value[0]);
  }
  if (typeof value === "object") {
    return value as Record<string, unknown>;
  }
  return null;
};

const pickImage = (value: unknown): string | null => {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return pickImage(value[0]);
  if (typeof value === "object" && value) {
    const maybeUrl = (value as { url?: string }).url;
    return maybeUrl ?? null;
  }
  return null;
};

const fallbackMetaField = ($: CheerioAPI, selector: string) =>
  $(selector).attr("content") ?? null;

const fallbackPriceExtraction = ($: CheerioAPI): number | null => {
  const candidates = [
    fallbackMetaField($, "meta[property='product:price:amount']"),
    fallbackMetaField($, "meta[property='og:price:amount']"),
    fallbackMetaField($, "meta[itemprop='price']"),
    fallbackMetaField($, "meta[name='price']"),
  ].filter(Boolean);
  for (const value of candidates) {
    const parsed = toNumber(value);
    if (parsed !== null) return parsed;
  }
  return null;
};

const fallbackCurrencyExtraction = ($: CheerioAPI): string | null => {
  const candidates = [
    fallbackMetaField($, "meta[property='product:price:currency']"),
    fallbackMetaField($, "meta[property='og:price:currency']"),
    fallbackMetaField($, "meta[itemprop='priceCurrency']"),
  ].filter(Boolean);
  return candidates.length ? sanitizeText(String(candidates[0])) : null;
};

export function normalizeProductFromDom(params: {
  $: CheerioAPI;
  resolvedUrl: string;
  domain: string;
  detectedAt?: string;
  fallbackName: string;
  market: PricewiseMarketCode;
  defaultCurrency?: string;
}): PricewiseProduct | null {
  const { $, resolvedUrl, domain, fallbackName } = params;
  const detectedAt = params.detectedAt ?? new Date().toISOString();
  const productNode = readJsonLd($);

  if (!productNode) {
    return null;
  }

  const name = sanitizeText(
    String(productNode.name ?? productNode.title ?? fallbackName ?? ""),
  );

  const offers = pickOffer(productNode.offers);
  const priceSpec = offers?.priceSpecification as { price?: unknown; priceCurrency?: string } | undefined;
  const rawPrice =
    offers?.price ??
    priceSpec?.price ??
    productNode.price ??
    null;
  const price = toNumber(rawPrice) ?? fallbackPriceExtraction($);
  const currency =
    (offers?.priceCurrency as string | undefined) ??
    priceSpec?.priceCurrency ??
    (productNode.priceCurrency as string | undefined) ??
    fallbackCurrencyExtraction($) ??
    params.defaultCurrency ??
    null;

  const brand = normaliseBrand(
    productNode.brand ?? (offers?.brand as unknown) ?? null,
  );
  const seller = normaliseBrand(
    (offers?.seller as unknown) ?? productNode.seller ?? null,
  );

  const category = productNode.category
    ? sanitizeText(String(productNode.category))
    : productNode.itemCategory
      ? sanitizeText(String(productNode.itemCategory))
      : null;

  const weight =
    parseWeight(productNode.weight, name) ??
    parseWeight(
      (productNode.additionalProperty as { value?: string } | undefined)?.value,
      name,
    );

  const aggregate = productNode.aggregateRating as
    | {
      ratingValue?: unknown;
      reviewCount?: unknown;
      ratingCount?: unknown;
    }
    | undefined;
  const rating = aggregate ? toNumber(aggregate.ratingValue ?? null) : null;
  const reviewCount = aggregate
    ? toNumber(aggregate.reviewCount ?? aggregate.ratingCount ?? null)
    : null;

  const availability = cleanAvailability(
    offers?.availability ?? productNode.availability ?? null,
  );

  const image = pickImage(productNode.image ?? null);

  const timestamp = (
    productNode.releaseDate ??
    offers?.priceValidUntil ??
    productNode.dateModified ??
    detectedAt
  ) as string | number | Date | undefined;

  const lastUpdated = timestamp && dayjs(timestamp).isValid()
    ? dayjs(timestamp).toISOString()
    : dayjs(detectedAt).toISOString();

  const normalizedName = slugify(name || fallbackName || resolvedUrl);
  const id = createHash("sha1")
    .update(`${normalizedName}:${domain}:${resolvedUrl}`)
    .digest("hex");

  const priceHistory: PriceObservation[] =
    price !== null
      ? [
        {
          price,
          currency: currency ?? null,
          timestamp: lastUpdated,
          source: domain,
          url: resolvedUrl,
        },
      ]
      : [];

  return {
    id,
    productName: name || fallbackName || resolvedUrl,
    normalizedName,
    brand: brand ?? null,
    weightGrams: weight ?? null,
    store: domain,
    market: params.market,
    price,
    currency: currency ?? null,
    availability: availability,
    rating,
    reviewCount,
    lastUpdated,
    url: resolvedUrl,
    image: image ?? null,
    seller: seller ?? null,
    category,
    priceHistory,
  };
}
