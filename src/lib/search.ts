import { Buffer } from "node:buffer";

import { load } from "cheerio";

import { resolveMarket } from "@/lib/pricewise/markets";
import { patternToRegex } from "@/lib/utils";
import { type SearchCandidate, type SearchOptions } from "@/lib/types";
import { validateUrl, URLValidationError } from "@/lib/security/url-validator";
import { performGoogleSearch } from "@/lib/google-search";
import { hasGoogleSearchConfigured } from "@/lib/env";

type BingRegion = {
  cc: string;
  setLang: string;
};

const BING_REGIONS: Record<string, BingRegion> = {
  es: { cc: "ES", setLang: "es-ES" },
  mx: { cc: "MX", setLang: "es-MX" },
  us: { cc: "US", setLang: "en-US" },
};

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

/**
 * Sanitizes search query to prevent injection attacks
 */
const sanitizeSearchQuery = (query: string): string => {
  // Remove potentially dangerous characters
  const sanitized = query
    .replace(/[<>"']/g, '') // Remove HTML/JS injection chars
    .replace(/[^\w\s\-_.áéíóúñÁÉÍÓÚÑ]/g, ' ') // Keep only safe chars
    .trim()
    .slice(0, 500); // Limit length

  return sanitized;
};

export async function performMetaSearch(
  options: SearchOptions,
): Promise<SearchCandidate[]> {
  const { query, allowedDomainPattern, maxPages, maxResults, market, useVerifiedStoresOnly } = options;
  const marketConfig = resolveMarket(market);
  const target = Math.max(maxResults ?? maxPages ?? 10, 1);
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;

  // SECURITY: Sanitize query to prevent injection
  const sanitizedQuery = sanitizeSearchQuery(query);

  // Apply domain filtering based on user preference
  let effectiveDomainPattern = allowedDomainPattern;

  // Only apply market whitelist if user explicitly enables "verified stores only"
  if (useVerifiedStoresOnly && !allowedDomainPattern) {
    effectiveDomainPattern = createDomainPattern(marketConfig.domainWhitelist);
    console.log("[Search] Aplicando filtro de tiendas verificadas", {
      market: marketConfig.code,
      storeCount: marketConfig.domainWhitelist.length,
    });
  }

  // Enhance query for e-commerce results
  const ecommerceQuery = enhanceQueryForShopping(sanitizedQuery, marketConfig.code);

  // Try Google Custom Search first if configured
  let results: SearchCandidate[] = [];

  if (hasGoogleSearchConfigured()) {
    console.log("[Search] Usando Google Custom Search API");
    results = await performGoogleSearch({
      query: ecommerceQuery,
      limit: target,
      marketCode: marketConfig.code,
    });

    // Filter by domain pattern if specified
    if (effectiveDomainPattern && results.length > 0) {
      const domainRegex = patternToRegex(effectiveDomainPattern);
      const filteredResults = results.filter((candidate) => {
        const hostname = new URL(candidate.url).hostname.toLowerCase().replace(/^www\./, "");
        return domainRegex?.test(hostname) ?? true;
      });

      const filtered = results.length - filteredResults.length;
      if (filtered > 0) {
        console.log("[Search] URLs filtradas por dominio", {
          filtered,
          pattern: effectiveDomainPattern,
        });
      }

      results = filteredResults;
    }
  }

  // Fallback to Bing if Google didn't return results
  if (results.length === 0) {
    console.log("[Search] Usando Bing como fallback");
    results = await performBingSearch({
      query: ecommerceQuery,
      allowedDomainPattern: effectiveDomainPattern,
      limit: target,
      marketCode: marketConfig.code,
      userAgent,
    });
  }

  if (results.length === 0) {
    console.warn("[Search] No se encontraron candidatos relevantes", {
      query,
      enhancedQuery: ecommerceQuery,
      market: marketConfig.code,
      domainFilter: effectiveDomainPattern || 'ninguno (búsqueda abierta)',
    });
  }

  return results;
}

/**
 * Enhances search query to prioritize e-commerce results
 */
function enhanceQueryForShopping(query: string, marketCode: string): string {
  // Add shopping intent keywords based on market
  const shoppingKeywords: Record<string, string[]> = {
    es: ['comprar', 'precio', 'tienda'],
    mx: ['comprar', 'precio', 'tienda'],
    us: ['buy', 'price', 'shop'],
  };

  const keywords = shoppingKeywords[marketCode] || shoppingKeywords.us;

  // Add the most relevant shopping keyword
  return `${query} ${keywords[0]}`;
}

/**
 * Creates a regex pattern that matches any domain in the whitelist
 */
function createDomainPattern(domains: string[]): string {
  if (domains.length === 0) return '';

  // Escape dots and create alternation pattern
  const escapedDomains = domains.map(d => d.replace(/\./g, '\\.'));
  return `(${escapedDomains.join('|')})$`;
}

const performBingSearch = async (params: {
  query: string;
  allowedDomainPattern?: string;
  limit: number;
  marketCode: string;
  userAgent: string;
}): Promise<SearchCandidate[]> => {
  const { query, allowedDomainPattern, limit, marketCode, userAgent } = params;
  const region = BING_REGIONS[marketCode] ?? { cc: "US", setLang: "en-US" };
  const collected = new Map<string, SearchCandidate>();
  const PAGE_SIZE = 10;
  const maxPages = Math.min(Math.ceil(limit / PAGE_SIZE), 6);

  for (let pageIndex = 0; pageIndex < maxPages && collected.size < limit; pageIndex += 1) {
    const first = pageIndex * PAGE_SIZE + 1;
    const url = new URL("https://www.bing.com/search");
    url.searchParams.set("q", query);
    url.searchParams.set("setLang", region.setLang);
    url.searchParams.set("cc", region.cc);
    url.searchParams.set("setmkt", `${region.setLang.toLowerCase()}`);
    url.searchParams.set("form", "QBLH");
    url.searchParams.set("qs", "n");
    url.searchParams.set("first", String(first));
    url.searchParams.set("count", String(PAGE_SIZE));

    // Force regional results
    url.searchParams.set("filt", "all");

    if (pageIndex === 0) {
      console.log("[Search] URL de búsqueda Bing:", {
        url: url.toString(),
        query,
        market: marketCode,
      });
    }

    try {
      const response = await fetch(url.toString(), {
        headers: {
          "User-Agent": userAgent,
          "Accept-Language": region.setLang,
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8",
          Referer: "https://www.bing.com/",
        },
        cache: "no-store",
      });

      if (!response.ok) {
        console.warn("[Search] Bing devolvió estado no esperado", {
          query,
          market: marketCode,
          requestUrl: url.toString(),
          status: response.status,
          statusText: response.statusText,
          pageIndex,
        });
        break;
      }

      const html = await response.text();
      const pageCandidates = extractBingCandidates(html, allowedDomainPattern, limit, marketCode);

      if (pageCandidates.length === 0) {
        const snippet = html.slice(0, 300).replace(/\s+/g, " ");
        console.warn("[Search] Bing no encontró resultados en la página solicitada", {
          query,
          market: marketCode,
          pageIndex,
          snippet,
        });
        continue;
      }

      let added = 0;
      for (const candidate of pageCandidates) {
        if (!collected.has(candidate.url)) {
          collected.set(candidate.url, candidate);
          added += 1;
        }
        if (collected.size >= limit) {
          break;
        }
      }

      console.log("[Search] candidatos extraídos desde Bing", {
        query,
        count: pageCandidates.length,
        pageIndex,
        market: marketCode,
        added,
        total: collected.size,
      });

      if (added === 0) {
        console.warn("[Search] Bing no aportó resultados nuevos en esta página", {
          query,
          market: marketCode,
          pageIndex,
        });
        continue;
      }
    } catch (error) {
      console.error("[Search] fallo en la petición a Bing", {
        query,
        market: marketCode,
        pageIndex,
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      });
      break;
    }
  }

  return Array.from(collected.values()).slice(0, limit);
};

const extractBingCandidates = (
  html: string,
  allowedDomainPattern: string | undefined,
  limit: number,
  marketCode: string,
): SearchCandidate[] => {
  const results: SearchCandidate[] = [];
  const marketConfig = resolveMarket(marketCode);

  const domainRegex = patternToRegex(allowedDomainPattern);
  let filteredByDomain = 0;
  let filteredByTLD = 0;

  const $ = load(html);
  $("li.b_algo").each((_idx, element) => {
    if (results.length >= limit) return false;
    const anchor = $(element).find("h2 a").first();
    const href = anchor.attr("href");
    if (!href) return;

    try {
      const resolvedHref = resolveBingHref(href);
      if (!resolvedHref) return;

      // SECURITY: Validate URL before adding to results
      try {
        validateUrl(resolvedHref);
      } catch (error) {
        if (error instanceof URLValidationError) {
          console.warn("[Search] URL rechazada por seguridad:", {
            url: resolvedHref,
            reason: error.message,
          });
          return;
        }
        throw error;
      }

      const hostname = new URL(resolvedHref).hostname.toLowerCase().replace(/^www\./, "");
      if (domainRegex && !domainRegex.test(hostname)) {
        filteredByDomain++;
        return;
      }

      // Check if TLD is allowed for this market
      const fullHostname = new URL(resolvedHref).hostname.toLowerCase();
      const isAllowedTLD = marketConfig.allowedTLDs.some(tld => fullHostname.endsWith(tld));
      if (!isAllowedTLD) {
        filteredByTLD++;
        return;
      }

      if (results.some((item) => item.url === resolvedHref)) return;

      const description =
        $(element).find(".b_caption p").first().text().trim() ||
        $(element).find("p").first().text().trim() ||
        "";
      const title = anchor.text().trim() || hostname;

      results.push({
        url: resolvedHref,
        title,
        description,
        source: hostname,
      });
    } catch {
      // ignored
    }
  });

  if (filteredByDomain > 0) {
    console.log("[Search] URLs filtradas por dominio no permitido", {
      filtered: filteredByDomain,
      pattern: allowedDomainPattern,
    });
  }

  if (filteredByTLD > 0) {
    console.log("[Search] URLs filtradas por TLD no permitido", {
      filtered: filteredByTLD,
      market: marketConfig.code,
      allowedTLDs: marketConfig.allowedTLDs,
    });
  }

  return results;
};

const resolveBingHref = (rawHref: string): string | null => {
  if (!rawHref) return null;
  const trimmed = rawHref.trim();
  if (!trimmed) return null;

  let tentative: URL;
  try {
    tentative = new URL(trimmed, "https://www.bing.com/");
  } catch {
    return null;
  }

  if (tentative.hostname.endsWith("bing.com") && tentative.pathname === "/ck/a") {
    const encodedTarget = tentative.searchParams.get("u");
    if (encodedTarget) {
      const decoded = decodeBingTrackingTarget(encodedTarget);
      if (decoded) {
        return decoded;
      }
    }
  }

  if (tentative.hostname.endsWith("bing.com") && tentative.searchParams.has("url")) {
    const urlParam = tentative.searchParams.get("url");
    if (urlParam) {
      try {
        const decoded = decodeURIComponent(urlParam);
        if (decoded.startsWith("http://") || decoded.startsWith("https://")) {
          return decoded;
        }
      } catch {
        // ignore malformed decode
      }
    }
  }

  return tentative.href;
};

const decodeBingTrackingTarget = (raw: string): string | null => {
  // SECURITY: Limit size to prevent DoS with huge base64 payloads
  const MAX_ENCODED_LENGTH = 10000;
  if (raw.length > MAX_ENCODED_LENGTH) {
    console.warn("[Search] Base64 payload demasiado grande, ignorando:", raw.length);
    return null;
  }

  const attempts: string[] = [];
  try {
    attempts.push(decodeURIComponent(raw));
  } catch {
    attempts.push(raw);
  }

  const addAttempt = (value: string) => {
    if (value.length > 2 && value.length < MAX_ENCODED_LENGTH) {
      attempts.push(value.slice(2));
    }
  };

  for (const attempt of [...attempts]) {
    addAttempt(attempt);
  }

  const seen = new Set<string>();
  for (const candidate of attempts) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    if (candidate.startsWith("http://") || candidate.startsWith("https://")) {
      return candidate;
    }

    const normalizedBase64 = candidate.replace(/-/g, "+").replace(/_/g, "/");
    try {
      const decoded = Buffer.from(normalizedBase64, "base64").toString("utf-8");
      if (decoded.startsWith("http://") || decoded.startsWith("https://")) {
        return decoded;
      }
    } catch {
      // ignore invalid base64
    }
  }

  return null;
};
