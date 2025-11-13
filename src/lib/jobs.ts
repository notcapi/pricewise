import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import pLimit from "p-limit";

import { resolveMarket } from "@/lib/pricewise/markets";
import { performMetaSearch } from "@/lib/search";
import { scrapePage } from "@/lib/scraper";
import { respectRobots } from "@/lib/robots";
import { delay } from "@/lib/utils";
import { env } from "@/lib/env";
import {
  type JobEvent,
  type JobLogEntry,
  type ScrapeJobSnapshot,
  type ScrapedPage,
  type SearchOptions,
} from "@/lib/types";

class JobManager {
  #jobs = new Map<string, ScrapeJobSnapshot>();
  #emitters = new Map<string, EventEmitter>();
  #cleanupInterval: NodeJS.Timeout;

  // TTL configuration
  private readonly JOB_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
  private readonly CLEANUP_INTERVAL_MS = 60 * 60 * 1000; // Run cleanup every hour
  private readonly MAX_JOBS = 1000; // Maximum jobs to keep in memory

  constructor() {
    // Start automatic cleanup
    this.#cleanupInterval = setInterval(() => {
      this.#cleanupOldJobs();
    }, this.CLEANUP_INTERVAL_MS);

    // Prevent the interval from blocking process exit
    if (this.#cleanupInterval.unref) {
      this.#cleanupInterval.unref();
    }

    console.log("[JobManager] Inicializado con cleanup automático cada", this.CLEANUP_INTERVAL_MS / 1000 / 60, "minutos");
  }

  createJob(options: SearchOptions) {
    const id = randomUUID();
    const job: ScrapeJobSnapshot = {
      id,
      status: "pending",
      query: options.query,
      options,
      totalCandidates: 0,
      processed: 0,
      succeeded: 0,
      skipped: 0,
      failed: 0,
      results: [],
      logs: [],
      startedAt: Date.now(),
    };

    this.#jobs.set(id, job);
    this.#emitters.set(id, new EventEmitter());
    this.#emitters.get(id)?.setMaxListeners(30);
    console.log("[JobManager] nuevo job creado", {
      id,
      query: options.query,
      options,
    });
    queueMicrotask(() => this.#runJob(id));
    return job;
  }

  getJob(jobId: string) {
    return this.#jobs.get(jobId);
  }

  subscribe(jobId: string, listener: (event: JobEvent) => void) {
    const emitter = this.#emitters.get(jobId);
    if (!emitter) {
      throw new Error("Job not found");
    }
    const handler = (event: JobEvent) => listener(event);
    emitter.on("event", handler);
    return () => emitter.off("event", handler);
  }

  emit(jobId: string, event: JobEvent) {
    const emitter = this.#emitters.get(jobId);
    if (!emitter) return;
    emitter.emit("event", event);
  }

  /**
   * Cancel a running job
   */
  cancelJob(jobId: string): boolean {
    const job = this.#jobs.get(jobId);
    if (!job) {
      console.warn("[JobManager] Intento de cancelar job inexistente:", jobId);
      return false;
    }

    if (job.status !== "running" && job.status !== "pending") {
      console.warn("[JobManager] Job no está en ejecución:", {
        jobId,
        status: job.status,
      });
      return false;
    }

    console.log("[JobManager] Cancelando job:", jobId);
    job.status = "failed";
    job.error = "Cancelado por el usuario";
    job.finishedAt = Date.now();

    this.#appendLog(job, {
      timestamp: Date.now(),
      level: "warn",
      message: "Job cancelado por el usuario",
    });

    this.emit(jobId, {
      type: "status",
      payload: { status: "failed", error: "Cancelado por el usuario" },
    });

    this.emit(jobId, { type: "full", payload: { ...job } });

    return true;
  }

  #appendLog(job: ScrapeJobSnapshot, entry: JobLogEntry, broadcast = true) {
    job.logs.unshift(entry);
    job.logs = job.logs.slice(0, 200);
    if (broadcast) {
      this.emit(job.id, { type: "log", payload: entry });
    }
  }

  async #runJob(jobId: string) {
    const job = this.#jobs.get(jobId);
    if (!job) return;
    job.status = "running";
    console.log("[JobManager] ejecutando job", { jobId });
    this.emit(job.id, { type: "status", payload: { status: "running" } });

    try {
      const market = resolveMarket(job.options.market);
      this.#appendLog(job, {
        timestamp: Date.now(),
        level: "info",
        message: `Mercado seleccionado: ${market.label} (${market.currency})`,
      });

      this.#appendLog(job, {
        timestamp: Date.now(),
        level: "info",
        message: `Iniciando metabúsqueda para "${job.query}"`,
      });

      if (job.options.allowedDomainPattern) {
        this.#appendLog(job, {
          timestamp: Date.now(),
          level: "info",
          message: `Filtrando dominios que coincidan con: ${job.options.allowedDomainPattern}`,
        });
      }

      if (job.options.depth > 1) {
        this.#appendLog(job, {
          timestamp: Date.now(),
          level: "info",
          message:
            "La demo procesa solo el primer nivel. Depth>1 puede habilitarse siguiendo enlaces internos en futuras iteraciones.",
        });
      }

      const requestedLimit = job.options.maxResults ?? job.options.maxPages ?? 10;

      const candidates = await performMetaSearch({
        ...job.options,
        maxResults: requestedLimit,
      });

      const filteredCandidates = [];
      for (const candidate of candidates) {
        try {
          const { allowed } = await respectRobots(candidate.url);
          if (!allowed) {
            this.#appendLog(job, {
              timestamp: Date.now(),
              level: "warn",
              message: "Robots.txt bloqueó la URL; no se procesará.",
              url: candidate.url,
            });
            continue;
          }
        } catch (error) {
          console.warn("[JobManager] no se pudo validar robots.txt", {
            url: candidate.url,
            error: error instanceof Error ? error.message : String(error),
          });
        }
        filteredCandidates.push(candidate);
        if (filteredCandidates.length >= requestedLimit) {
          break;
        }
      }

      job.totalCandidates = filteredCandidates.length;

      if (job.totalCandidates === 0) {
        this.#appendLog(job, {
          timestamp: Date.now(),
          level: "warn",
          message: "No se encontraron resultados que cumplan los filtros.",
        });
      } else {
        this.#appendLog(job, {
          timestamp: Date.now(),
          level: "info",
          message: `Procesando ${job.totalCandidates} enlaces relevantes.`,
        });
      }

      this.emit(job.id, {
        type: "progress",
        payload: {
          processed: job.processed,
          succeeded: job.succeeded,
          skipped: job.skipped,
          failed: job.failed,
          totalCandidates: job.totalCandidates,
        },
      });

      const toProcess = filteredCandidates.slice(0, job.totalCandidates);

      // Use p-limit for controlled concurrency
      const concurrency = env.PRICEWISE_MAX_CONCURRENT;
      const limit = pLimit(concurrency);

      // Track last request time per domain for rate limiting
      const domainDelays = new Map<string, number>();

      this.#appendLog(job, {
        timestamp: Date.now(),
        level: "info",
        message: `Iniciando scraping paralelo con concurrencia ${concurrency}`,
      });

      // Create tasks for parallel execution
      const tasks = toProcess.map((candidate, index) =>
        limit(async () => {
          // Check if job was cancelled
          if (job.status !== "running") {
            return;
          }

          this.#appendLog(job, {
            timestamp: Date.now(),
            level: "info",
            message: `(${index + 1}/${toProcess.length}) Procesando → ${candidate.title}`,
            url: candidate.url,
          });

          // Rate limiting per domain
          const domain = new URL(candidate.url).hostname;
          const lastRequest = domainDelays.get(domain) || 0;
          const elapsed = Date.now() - lastRequest;
          const waitTime = job.options.waitBetweenMs ?? 1200;

          if (elapsed < waitTime) {
            const delayNeeded = waitTime - elapsed;
            await delay(delayNeeded);
          }

          // Update domain timestamp
          domainDelays.set(domain, Date.now());

          try {
            const { page, logs } = await scrapePage(
              candidate.url,
              job.options,
              index,
            );

            logs.forEach((log) => this.#appendLog(job, log));
            this.#registerResult(job, page);
            this.emit(job.id, { type: "result", payload: page });
            this.emit(job.id, {
              type: "progress",
              payload: {
                processed: job.processed,
                succeeded: job.succeeded,
                skipped: job.skipped,
                failed: job.failed,
                totalCandidates: job.totalCandidates,
              },
            });
          } catch (error) {
            this.#appendLog(job, {
              timestamp: Date.now(),
              level: "error",
              message: `Error procesando ${candidate.url}: ${error instanceof Error ? error.message : String(error)}`,
              url: candidate.url,
            });
          }
        }),
      );

      // Wait for all tasks to complete
      await Promise.allSettled(tasks);

      job.status = "completed";
      job.finishedAt = Date.now();
      console.log("[JobManager] job completado", {
        jobId,
        processed: job.processed,
        succeeded: job.succeeded,
        failed: job.failed,
      });
      this.emit(job.id, {
        type: "status",
        payload: { status: "completed" },
      });
      this.emit(job.id, { type: "full", payload: { ...job } });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Error desconocido";
      const causeRaw = error instanceof Error ? (error as { cause?: unknown }).cause : undefined;
      const causeMessage =
        causeRaw instanceof Error
          ? causeRaw.message
          : typeof causeRaw === "string"
            ? causeRaw
            : causeRaw !== undefined
              ? JSON.stringify(causeRaw)
              : undefined;
      console.error("[JobManager] job falló", {
        jobId,
        error: message,
        cause: causeMessage,
      });
      this.#appendLog(job, {
        timestamp: Date.now(),
        level: "error",
        message: `Fallo durante el scraping: ${message}`,
      });
      if (causeMessage) {
        this.#appendLog(job, {
          timestamp: Date.now(),
          level: "error",
          message: `Detalle del fallo: ${causeMessage}`,
        });
      }
      job.status = "failed";
      job.error = message;
      job.finishedAt = Date.now();
      this.emit(job.id, {
        type: "status",
        payload: { status: "failed", error: message },
      });
      this.emit(job.id, { type: "full", payload: { ...job } });
    }
  }

  #registerResult(job: ScrapeJobSnapshot, page: ScrapedPage) {
    job.processed += 1;
    job.results = [...job.results, page];

    switch (page.status) {
      case "success":
        job.succeeded += 1;
        break;
      case "skipped":
        job.skipped += 1;
        break;
      default:
        job.failed += 1;
        break;
    }
  }

  /**
   * Cleanup old jobs that have exceeded TTL
   */
  #cleanupOldJobs() {
    const now = Date.now();
    const cutoffTime = now - this.JOB_TTL_MS;
    let deletedCount = 0;

    for (const [id, job] of this.#jobs.entries()) {
      // Only delete finished jobs that are old
      if (
        (job.status === "completed" || job.status === "failed") &&
        job.finishedAt &&
        job.finishedAt < cutoffTime
      ) {
        this.#jobs.delete(id);
        this.#emitters.delete(id);
        deletedCount++;
      }
    }

    if (deletedCount > 0) {
      console.log(`[JobManager] Limpieza automática: ${deletedCount} jobs eliminados (TTL: ${this.JOB_TTL_MS / 1000 / 60 / 60}h)`);
    }

    // If we still have too many jobs, delete oldest completed ones
    if (this.#jobs.size > this.MAX_JOBS) {
      this.#cleanupOldestJobs();
    }
  }

  /**
   * Emergency cleanup: delete oldest completed jobs if we hit MAX_JOBS limit
   */
  #cleanupOldestJobs() {
    const completedJobs = Array.from(this.#jobs.entries())
      .filter(([_, job]) => job.status === "completed" || job.status === "failed")
      .sort(([_, a], [__, b]) => (a.finishedAt || 0) - (b.finishedAt || 0));

    const toDelete = completedJobs.slice(0, Math.ceil(this.MAX_JOBS * 0.2)); // Delete 20%

    for (const [id] of toDelete) {
      this.#jobs.delete(id);
      this.#emitters.delete(id);
    }

    console.warn(
      `[JobManager] Límite de jobs alcanzado (${this.MAX_JOBS}). Eliminados ${toDelete.length} jobs más antiguos.`
    );
  }

  /**
   * Get statistics about current jobs
   */
  getStats() {
    const stats = {
      total: this.#jobs.size,
      pending: 0,
      running: 0,
      completed: 0,
      failed: 0,
    };

    for (const job of this.#jobs.values()) {
      switch (job.status) {
        case "pending":
          stats.pending++;
          break;
        case "running":
          stats.running++;
          break;
        case "completed":
          stats.completed++;
          break;
        case "failed":
          stats.failed++;
          break;
      }
    }

    return stats;
  }

  /**
   * Manually trigger cleanup (for testing or admin endpoints)
   */
  triggerCleanup() {
    this.#cleanupOldJobs();
  }

  /**
   * Cleanup on destroy (for graceful shutdown)
   */
  destroy() {
    clearInterval(this.#cleanupInterval);
    this.#jobs.clear();
    this.#emitters.clear();
    console.log("[JobManager] Destroyed and cleaned up");
  }
}

declare global {
  var __scrapewiseJobManager: JobManager | undefined;
}

const jobManager =
  globalThis.__scrapewiseJobManager ?? new JobManager();

if (!globalThis.__scrapewiseJobManager) {
  globalThis.__scrapewiseJobManager = jobManager;
}

export { jobManager };
