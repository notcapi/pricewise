/**
 * Google Custom Search API Integration
 * Provides better regional results than Bing
 */

import { env } from "./env";
import { type SearchCandidate } from "./types";
import { resolveMarket } from "./pricewise/markets";

type GoogleSearchResult = {
  title: string;
  link: string;
  snippet?: string;
  displayLink?: string;
};

type GoogleSearchResponse = {
  items?: GoogleSearchResult[];
  searchInformation?: {
    totalResults: string;
  };
  error?: {
    code: number;
    message: string;
  };
};

/**
 * Performs a search using Google Custom Search API
 * Returns empty array if API is not configured or on error
 */
export async function performGoogleSearch(params: {
  query: string;
  limit: number;
  marketCode: string;
}): Promise<SearchCandidate[]> {
  const { query, limit, marketCode } = params;

  // Check if Google Search is configured
  if (!env.GOOGLE_SEARCH_API_KEY || !env.GOOGLE_SEARCH_ENGINE_ID) {
    console.log("[GoogleSearch] API no configurada, usando fallback");
    return [];
  }

  const results: SearchCandidate[] = [];
  const maxResultsPerPage = 10;
  const pages = Math.min(Math.ceil(limit / maxResultsPerPage), 10); // Google max 100 results

  // Language/region mapping
  const glMap: Record<string, string> = {
    es: "es",
    mx: "mx",
    us: "us",
  };

  const hlMap: Record<string, string> = {
    es: "es",
    mx: "es",
    us: "en",
  };

  const gl = glMap[marketCode] || "us";
  const hl = hlMap[marketCode] || "en";

  try {
    for (let page = 0; page < pages && results.length < limit; page++) {
      const start = page * maxResultsPerPage + 1;

      const url = new URL("https://www.googleapis.com/customsearch/v1");
      url.searchParams.set("key", env.GOOGLE_SEARCH_API_KEY);
      url.searchParams.set("cx", env.GOOGLE_SEARCH_ENGINE_ID);
      url.searchParams.set("q", query);
      url.searchParams.set("num", String(maxResultsPerPage));
      url.searchParams.set("start", String(start));
      url.searchParams.set("gl", gl); // Geographic location
      url.searchParams.set("hl", hl); // Interface language

      if (page === 0) {
        console.log("[GoogleSearch] Búsqueda:", {
          query,
          gl,
          hl,
          limit,
        });
      }

      const response = await fetch(url.toString(), {
        headers: {
          Accept: "application/json",
        },
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.error("[GoogleSearch] Error en la API:", {
          status: response.status,
          statusText: response.statusText,
          error: errorData,
        });
        break;
      }

      const data: GoogleSearchResponse = await response.json();

      if (data.error) {
        console.error("[GoogleSearch] Error de Google:", {
          code: data.error.code,
          message: data.error.message,
        });
        break;
      }

      if (!data.items || data.items.length === 0) {
        console.log("[GoogleSearch] No hay más resultados", {
          query,
          page,
        });
        break;
      }

      for (const item of data.items) {
        if (results.length >= limit) break;

        results.push({
          url: item.link,
          title: item.title,
          description: item.snippet || "",
          source: item.displayLink || new URL(item.link).hostname,
        });
      }

      console.log("[GoogleSearch] Página procesada:", {
        page,
        resultados: data.items.length,
        total: results.length,
      });
    }

    // Filter by allowed TLDs for this market
    const marketConfig = resolveMarket(marketCode);
    const filteredResults = results.filter(candidate => {
      try {
        const url = new URL(candidate.url);
        const hostname = url.hostname.toLowerCase();
        const isAllowed = marketConfig.allowedTLDs.some(tld => hostname.endsWith(tld));

        if (!isAllowed) {
          console.log("[GoogleSearch] URL filtrada por TLD no permitido:", {
            url: candidate.url,
            hostname,
            allowedTLDs: marketConfig.allowedTLDs,
          });
        }

        return isAllowed;
      } catch {
        return false;
      }
    });

    const filteredCount = results.length - filteredResults.length;
    if (filteredCount > 0) {
      console.log("[GoogleSearch] URLs filtradas por TLD:", {
        filtered: filteredCount,
        market: marketConfig.code,
        allowedTLDs: marketConfig.allowedTLDs,
      });
    }

    console.log("[GoogleSearch] Búsqueda completada:", {
      query,
      resultados: filteredResults.length,
      filtrados: filteredCount,
    });

    return filteredResults.slice(0, limit);
  } catch (error) {
    console.error("[GoogleSearch] Error inesperado:", {
      error: error instanceof Error ? error.message : String(error),
      query,
    });
    return [];
  }
}
