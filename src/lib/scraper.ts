import { load } from "cheerio";
import dayjs from "dayjs";

import { respectRobots } from "@/lib/robots";
import {
  extractDomain,
  sanitizeText,
  textChunks,
  delay,
} from "@/lib/utils";
import {
  type JobLogEntry,
  type ScrapedPage,
  type SearchOptions,
} from "@/lib/types";
import { resolveMarket } from "@/lib/pricewise/markets";
import { normalizeProductFromDom } from "@/lib/pricewise/normalizer";
import { validateUrl, URLValidationError } from "@/lib/security/url-validator";
import { env } from "@/lib/env";
import { browserPool } from "@/lib/browser-pool";

type ScrapeAttemptResult = {
  html: string | null;
  resolvedUrl: string;
  status: number;
  method: "fetch" | "playwright";
  headers?: Headers;
};

const USER_AGENTS = [
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.6422.78 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.6367.207 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0",
];

const pickUserAgent = (seed: number) =>
  USER_AGENTS[Math.abs(seed) % USER_AGENTS.length];

const fetchWithNode = async (
  url: string,
  userAgent: string,
): Promise<ScrapeAttemptResult> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, env.PRICEWISE_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": userAgent,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8",
        "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
        "Cache-Control": "no-cache",
      },
      signal: controller.signal,
    });

    const status = response.status;
    const resolvedUrl = response.url;
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("text/html")) {
      return { html: null, resolvedUrl, status, method: "fetch" };
    }

    const html = await response.text();
    return { html, resolvedUrl, status, method: "fetch", headers: response.headers };
  } catch {
    return { html: null, resolvedUrl: url, status: 0, method: "fetch" };
  } finally {
    clearTimeout(timeoutId);
  }
};

const fetchWithPlaywright = async (
  url: string,
  userAgent: string,
): Promise<ScrapeAttemptResult> => {
  try {
    // Use browser pool instead of launching a new browser each time
    const result = await browserPool.withPage(
      async (page) => {
        await page.goto(url, {
          waitUntil: "domcontentloaded",
          timeout: 20000,
        });
        await delay(2000); // allow extra async content
        const html = await page.content();
        const resolvedUrl = page.url();
        return { html, resolvedUrl };
      },
      {
        userAgent,
        viewport: { width: 1280, height: 720 },
      },
    );

    return {
      html: result.html,
      resolvedUrl: result.resolvedUrl,
      status: 200,
      method: "playwright",
    };
  } catch (error) {
    console.error("[Scraper] Playwright error:", error);
    return { html: null, resolvedUrl: url, status: 0, method: "playwright" };
  }
};

const extractHeadings = ($: ReturnType<typeof load>) => ({
  h1: $("h1")
    .map((_i, el) => $(el).text().trim())
    .get()
    .filter(Boolean)
    .slice(0, 5),
  h2: $("h2")
    .map((_i, el) => $(el).text().trim())
    .get()
    .filter(Boolean)
    .slice(0, 8),
  h3: $("h3")
    .map((_i, el) => $(el).text().trim())
    .get()
    .filter(Boolean)
    .slice(0, 10),
});

const pickParagraphs = ($: ReturnType<typeof load>) =>
  $("p")
    .map((_i, el) => sanitizeText($(el).text()))
    .get()
    .filter((text) => text.length > 60)
    .slice(0, 5);

const computeWordCount = ($: ReturnType<typeof load>) =>
  sanitizeText($("body").text()).split(/\s+/).filter(Boolean).length;

const extractLinks = (
  $: ReturnType<typeof load>,
  baseHost: string,
): { internal: string[]; external: string[]; extraLinks: string[] } => {
  const internal = new Set<string>();
  const external = new Set<string>();

  $("a[href]").each((_i, el) => {
    const href = $(el).attr("href");
    if (!href || href.startsWith("#") || href.startsWith("mailto:")) return;
    try {
      const url = new URL(href, `https://${baseHost}`);
      if (url.hostname.replace(/^www\./, "") === baseHost) {
        internal.add(url.href);
      } else {
        external.add(url.href);
      }
    } catch {
      // ignore malformed links
    }
  });

  return {
    internal: Array.from(internal).slice(0, 20),
    external: Array.from(external).slice(0, 20),
    extraLinks: Array.from(external).concat(Array.from(internal)).slice(0, 10),
  };
};

const detectPublishedDate = ($: ReturnType<typeof load>) => {
  const metaDate =
    $("meta[property*='date'], meta[name*='date']").attr("content") ??
    $("time[datetime]").attr("datetime");
  if (metaDate) {
    const parsed = dayjs(metaDate);
    if (parsed.isValid()) {
      return parsed.toISOString();
    }
  }

  const textDate = $("time").first().text();
  if (textDate) {
    const parsed = dayjs(textDate);
    if (parsed.isValid()) {
      return parsed.toISOString();
    }
  }

  const jsonLd = $("script[type='application/ld+json']").first().text();
  if (jsonLd) {
    try {
      const json = JSON.parse(jsonLd);
      const date =
        json.datePublished ??
        json.dateCreated ??
        json.dateModified ??
        json?.["@graph"]?.[0]?.datePublished;
      if (date) {
        const parsed = dayjs(Array.isArray(date) ? date[0] : date);
        if (parsed.isValid()) {
          return parsed.toISOString();
        }
      }
    } catch {
      // ignore
    }
  }

  return undefined;
};

export async function scrapePage(
  url: string,
  options: SearchOptions,
  seed: number,
): Promise<{ page: ScrapedPage; logs: JobLogEntry[] }> {
  const logs: JobLogEntry[] = [];
  const marketConfig = resolveMarket(options.market);

  // SECURITY: Validate URL to prevent SSRF attacks
  try {
    validateUrl(url);
  } catch (error) {
    if (error instanceof URLValidationError) {
      const page: ScrapedPage = {
        url,
        resolvedUrl: url,
        domain: extractDomain(url),
        title: "",
        description: "",
        summary: "",
        status: "error",
        statusMessage: `Seguridad: ${error.message}`,
        headings: { h1: [], h2: [], h3: [] },
        topParagraphs: [],
        wordCount: 0,
        links: { internal: [], external: [] },
        extraLinks: [],
        meta: {},
        product: null,
      };
      logs.push({
        timestamp: Date.now(),
        level: "error",
        message: `URL rechazada por validación de seguridad: ${error.message}`,
        url,
      });
      return { page, logs };
    }
    throw error;
  }

  if (options.useProxy) {
    logs.push({
      timestamp: Date.now(),
      level: "info",
      message:
        "Uso de proxy solicitado. Para la demo no se aplica proxy real, pero aquí se integraría el pool.",
      url,
    });
  }

  const ua = options.userAgent ?? pickUserAgent(seed);
  const { allowed, crawlDelay } = await respectRobots(url);
  if (!allowed) {
    const page: ScrapedPage = {
      url,
      resolvedUrl: url,
      domain: extractDomain(url),
      title: "",
      description: "",
      summary: "",
      status: "skipped",
      statusMessage: "Bloqueado por robots.txt",
      headings: { h1: [], h2: [], h3: [] },
      topParagraphs: [],
      wordCount: 0,
      links: { internal: [], external: [] },
      extraLinks: [],
      meta: {},
      product: null,
    };
    logs.push({
      timestamp: Date.now(),
      level: "warn",
      message: "Robots.txt bloqueó la URL; se omite.",
      url,
    });
    return { page, logs };
  }

  if (crawlDelay) {
    logs.push({
      timestamp: Date.now(),
      level: "info",
      message: `Respetando crawl-delay (${crawlDelay}s) anunciado en robots.txt`,
      url,
    });
    await delay(crawlDelay * 1000);
  }

  let attempt = await fetchWithNode(url, ua);
  if (!attempt.html && options.useHeadless) {
    logs.push({
      timestamp: Date.now(),
      level: "warn",
      message:
        "Contenido vacío o bloqueado. Intentando con Playwright desde el browser pool.",
      url,
    });
    attempt = await fetchWithPlaywright(url, ua);
    if (!attempt.html) {
      logs.push({
        timestamp: Date.now(),
        level: "warn",
        message:
          "Playwright no logró renderizar la página. Verifica la instalación con: npx playwright install",
        url,
      });
    }
  }

  if (!attempt.html) {
    const page: ScrapedPage = {
      url,
      resolvedUrl: attempt.resolvedUrl,
      domain: extractDomain(url),
      title: "",
      description: "",
      summary: "",
      status: "error",
      statusMessage:
        attempt.status === 0
          ? "Fallo de red o timeout"
          : `Respuesta inesperada (${attempt.status})`,
      headings: { h1: [], h2: [], h3: [] },
      topParagraphs: [],
      wordCount: 0,
      links: { internal: [], external: [] },
      extraLinks: [],
      meta: {},
      product: null,
    };
    logs.push({
      timestamp: Date.now(),
      level: "error",
      message: page.statusMessage ?? "No se pudo obtener contenido",
      url,
    });
    return { page, logs };
  }

  const $ = load(attempt.html);

  const title =
    $("meta[property='og:title']").attr("content") ??
    $("title").first().text().trim() ??
    "";
  const description =
    $("meta[name='description']").attr("content") ??
    $("meta[property='og:description']").attr("content") ??
    "";
  const headings = extractHeadings($);
  const topParagraphs = pickParagraphs($);
  const wordCount = computeWordCount($);
  const links = extractLinks($, extractDomain(attempt.resolvedUrl));
  const detectedAt = detectPublishedDate($);
  const domain = extractDomain(attempt.resolvedUrl);
  const summarySourceCandidate =
    topParagraphs.slice(0, 2).join(" ").slice(0, 400) ||
    description ||
    headings.h1.join(". ");
  const normalizedProduct = normalizeProductFromDom({
    $,
    resolvedUrl: attempt.resolvedUrl,
    domain,
    detectedAt,
    fallbackName:
      title ||
      headings.h1[0] ||
      description ||
      summarySourceCandidate ||
      attempt.resolvedUrl,
    market: marketConfig.code,
    defaultCurrency: marketConfig.currency,
  });

  const summary = textChunks(summarySourceCandidate || description || "", 380);

  const page: ScrapedPage = {
    url,
    resolvedUrl: attempt.resolvedUrl,
    domain: extractDomain(attempt.resolvedUrl),
    title,
    description,
    summary,
    status: "success",
    headings,
    topParagraphs,
    wordCount,
    links: { internal: links.internal, external: links.external },
    extraLinks: links.extraLinks,
    detectedAt,
    meta: {
      fetchedWith: attempt.method,
      contentLength: attempt.html.length,
    },
    product: normalizedProduct,
  };

  logs.push({
    timestamp: Date.now(),
    level: "info",
    message: `Scraping completado con ${attempt.method}.`,
    url,
  });

  return { page, logs };
}
