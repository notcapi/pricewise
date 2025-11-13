import type { PricewiseMarketCode } from "@/lib/pricewise/markets";
import type { PricewiseProduct } from "@/lib/pricewise/types";

export type SearchOptions = {
  query: string;
  maxPages: number;
  depth: number;
  waitBetweenMs: number;
  useHeadless: boolean;
  useProxy: boolean;
  allowedDomainPattern?: string;
  maxResults?: number;
  userAgent?: string;
  jobLabel?: string;
  market: PricewiseMarketCode;
  useVerifiedStoresOnly?: boolean;
};

export type SearchCandidate = {
  url: string;
  title: string;
  description?: string;
  source?: string;
};

export type LinkSummary = {
  internal: string[];
  external: string[];
};

export type HeadingSummary = {
  h1: string[];
  h2: string[];
  h3: string[];
};

export type ScrapedPage = {
  url: string;
  resolvedUrl: string;
  domain: string;
  title: string;
  description: string;
  summary: string;
  status: "pending" | "skipped" | "success" | "error";
  statusMessage?: string;
  detectedAt?: string;
  headings: HeadingSummary;
  topParagraphs: string[];
  wordCount: number;
  links: LinkSummary;
  extraLinks: string[];
  meta: Record<string, string | number | null | undefined>;
  product: PricewiseProduct | null;
};

export type JobLogEntry = {
  timestamp: number;
  level: "info" | "warn" | "error";
  message: string;
  url?: string;
};

export type ScrapeJobSnapshot = {
  id: string;
  status: "pending" | "running" | "completed" | "failed";
  query: string;
  options: SearchOptions;
  totalCandidates: number;
  processed: number;
  succeeded: number;
  skipped: number;
  failed: number;
  results: ScrapedPage[];
  logs: JobLogEntry[];
  startedAt: number;
  finishedAt?: number;
  error?: string;
};

export type JobEvent =
  | { type: "log"; payload: JobLogEntry }
  | { type: "progress"; payload: Pick<ScrapeJobSnapshot, "processed" | "succeeded" | "skipped" | "failed" | "totalCandidates"> }
  | { type: "result"; payload: ScrapedPage }
  | { type: "status"; payload: { status: ScrapeJobSnapshot["status"]; error?: string } }
  | { type: "full"; payload: ScrapeJobSnapshot };
