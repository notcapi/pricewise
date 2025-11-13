"use server";

import { NextRequest } from "next/server";
import { z } from "zod";

import { buildCsv } from "@/lib/export/csv";
import { buildExcel } from "@/lib/export/excel";
import { buildJson } from "@/lib/export/json";
import { jobManager } from "@/lib/jobs";
import {
  buildExportRows,
  extractProductsFromResults,
  flagBestPrices,
} from "@/lib/pricewise/transform";
import { exportRateLimiter, getClientIp } from "@/lib/security/rate-limiter";

const exportSchema = z.object({
  jobId: z.string().min(1),
  format: z.enum(["csv", "json", "excel"]),
});

const attachmentHeaders = (filename: string, mime: string) => ({
  "Content-Type": mime,
  "Content-Disposition": `attachment; filename="${filename}"`,
  "Cache-Control": "no-cache",
});

export async function POST(request: NextRequest) {
  try {
    // SECURITY: Rate limiting for exports
    const clientIp = getClientIp(request);
    const rateLimitResult = exportRateLimiter.check(clientIp);

    if (!rateLimitResult.allowed) {
      return new Response(
        JSON.stringify({
          error: "Rate limit excedido",
          retryAfter: rateLimitResult.retryAfter,
          message: `Has excedido el límite de exportaciones. Intenta de nuevo en ${rateLimitResult.retryAfter} segundos.`,
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": String(rateLimitResult.retryAfter),
            "X-RateLimit-Limit": "20",
            "X-RateLimit-Remaining": "0",
            "X-RateLimit-Reset": String(Math.floor(rateLimitResult.resetAt / 1000)),
          },
        },
      );
    }

    const body = await request.json();
    const { jobId, format } = exportSchema.parse(body);

    const job = jobManager.getJob(jobId);
    if (!job) {
      return new Response(JSON.stringify({ error: "Job no encontrado" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }

    const products = extractProductsFromResults(job.results ?? []);
    if (!products.length) {
      return new Response(
        JSON.stringify({
          error: "No hay datos normalizados para exportar. Finaliza un scrape con productos compatibles.",
        }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    const withBestPrice = flagBestPrices(products);
    const rows = buildExportRows(withBestPrice);

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    if (format === "json") {
      const content = buildJson(rows);
      return new Response(content, {
        status: 200,
        headers: attachmentHeaders(
          `pricewise-results-${timestamp}.json`,
          "application/json",
        ),
      });
    }

    if (format === "csv") {
      const csv = buildCsv(rows);
      return new Response(csv, {
        status: 200,
        headers: attachmentHeaders(
          `pricewise-results-${timestamp}.csv`,
          "text/csv; charset=utf-8",
        ),
      });
    }

    const buffer = await buildExcel(rows, withBestPrice);
    // Convert Buffer to Uint8Array for Response
    const uint8Array = new Uint8Array(buffer);
    return new Response(uint8Array, {
      status: 200,
      headers: attachmentHeaders(
        `pricewise-results-${timestamp}.xlsx`,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return new Response(
        JSON.stringify({
          error: "Parámetros inválidos",
          details: error.flatten(),
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }

    console.error("[pricewise/export] error", error);
    return new Response(
      JSON.stringify({
        error: "No se pudo generar la exportación",
      }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
}
