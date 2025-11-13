import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { jobManager } from "@/lib/jobs";
import { DEFAULT_MARKET, MARKET_CODES, resolveMarket } from "@/lib/pricewise/markets";
import { type SearchOptions } from "@/lib/types";
import { searchRateLimiter, getClientIp } from "@/lib/security/rate-limiter";

const searchSchema = z.object({
  query: z.string().min(3, "Introduce al menos 3 caracteres"),
  maxPages: z.coerce.number().int().min(1).max(30).default(10),
  depth: z.coerce.number().int().min(1).max(3).default(1),
  waitBetweenMs: z.coerce.number().int().min(0).max(10000).default(1200),
  useHeadless: z.boolean().default(false),
  useProxy: z.boolean().default(false),
  allowedDomainPattern: z.string().trim().optional(),
  market: z.enum(MARKET_CODES).default(DEFAULT_MARKET),
});

export async function POST(request: NextRequest) {
  try {
    // SECURITY: Rate limiting
    const clientIp = getClientIp(request);
    const rateLimitResult = searchRateLimiter.check(clientIp);

    if (!rateLimitResult.allowed) {
      return NextResponse.json(
        {
          error: "Rate limit excedido",
          retryAfter: rateLimitResult.retryAfter,
          message: `Has excedido el límite de búsquedas. Intenta de nuevo en ${rateLimitResult.retryAfter} segundos.`,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimitResult.retryAfter),
            "X-RateLimit-Limit": "5",
            "X-RateLimit-Remaining": "0",
            "X-RateLimit-Reset": String(Math.floor(rateLimitResult.resetAt / 1000)),
          },
        },
      );
    }

    const raw = await request.json();
    const parsed = searchSchema.parse(raw);

    const options: SearchOptions = {
      query: parsed.query,
      maxPages: parsed.maxPages,
      depth: parsed.depth,
      waitBetweenMs: parsed.waitBetweenMs,
      useHeadless: parsed.useHeadless,
      useProxy: parsed.useProxy,
      allowedDomainPattern: parsed.allowedDomainPattern || undefined,
      market: parsed.market,
      maxResults: parsed.maxPages,
    };

    const marketConfig = resolveMarket(parsed.market);
    console.log("[Search API] job recibido", {
      query: parsed.query,
      market: marketConfig.code,
      currency: marketConfig.currency,
    });

    const job = jobManager.createJob(options);

    // Return with rate limit headers
    return NextResponse.json(
      { jobId: job.id },
      {
        headers: {
          "X-RateLimit-Limit": "5",
          "X-RateLimit-Remaining": String(rateLimitResult.remaining),
          "X-RateLimit-Reset": String(Math.floor(rateLimitResult.resetAt / 1000)),
        },
      },
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({
        error: "Parámetros inválidos",
        details: error.flatten(),
      }, { status: 400 });
    }

    return NextResponse.json({
      error: "No se pudo iniciar la búsqueda",
      details: error instanceof Error ? error.message : String(error),
    }, { status: 500 });
  }
}
