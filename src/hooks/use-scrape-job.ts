import { useCallback, useEffect, useRef, useState } from "react";

import { toast } from "@/components/ui/use-toast";
import { type ExportFormat } from "@/lib/pricewise/types";
import {
  type JobLogEntry,
  type ScrapeJobSnapshot,
  type ScrapedPage,
  type SearchOptions,
  type JobEvent,
} from "@/lib/types";

const MAX_LOGS = 200;

export type StartJobPayload = SearchOptions;

type ProgressState = {
  processed: number;
  succeeded: number;
  skipped: number;
  failed: number;
  totalCandidates: number;
};

const defaultProgress: ProgressState = {
  processed: 0,
  succeeded: 0,
  skipped: 0,
  failed: 0,
  totalCandidates: 0,
};

export function useScrapeJob() {
  const eventSourceRef = useRef<EventSource | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [status, setStatus] = useState<ScrapeJobSnapshot["status"] | "idle">(
    "idle",
  );
  const [snapshot, setSnapshot] = useState<ScrapeJobSnapshot | null>(null);
  const [progress, setProgress] = useState<ProgressState>(defaultProgress);
  const [results, setResults] = useState<ScrapedPage[]>([]);
  const [logs, setLogs] = useState<JobLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportState, setExportState] = useState<{ isExporting: boolean; format: ExportFormat | null }>({
    isExporting: false,
    format: null,
  });

  const reset = useCallback(() => {
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
    setJobId(null);
    setStatus("idle");
    setSnapshot(null);
    setProgress(defaultProgress);
    setResults([]);
    setLogs([]);
    setIsLoading(false);
    setError(null);
    setExportState({ isExporting: false, format: null });
  }, []);

  const handleEvent = useCallback((event: JobEvent) => {
    switch (event.type) {
      case "full":
        setSnapshot(event.payload);
        setResults(event.payload.results ?? []);
        setLogs(event.payload.logs ?? []);
        setProgress({
          processed: event.payload.processed ?? 0,
          succeeded: event.payload.succeeded ?? 0,
          skipped: event.payload.skipped ?? 0,
          failed: event.payload.failed ?? 0,
          totalCandidates: event.payload.totalCandidates ?? 0,
        });
        setStatus(event.payload.status ?? "pending");
        break;
      case "log":
        setLogs((prev) => [event.payload, ...prev].slice(0, MAX_LOGS));
        break;
      case "progress":
        setProgress(event.payload);
        break;
      case "result":
        setResults((prev) => {
          const existingIndex = prev.findIndex(
            (item) => item.url === event.payload.url,
          );
          if (existingIndex >= 0) {
            const updated = [...prev];
            updated[existingIndex] = event.payload;
            return updated;
          }
          return [...prev, event.payload];
        });
        break;
      case "status":
        setStatus(event.payload.status);
        if (event.payload.status === "failed" && event.payload.error) {
          setError(event.payload.error);
          toast({
            title: "Scraping fallido",
            description: event.payload.error,
            variant: "destructive",
          });
        }
        if (event.payload.status === "completed") {
          toast({
            title: "Scrape finalizado",
            description: "Se completó el procesamiento de todos los enlaces.",
          });
        }
        break;
      default:
        break;
    }
  }, []);

  const subscribeToJob = useCallback(
    (nextJobId: string) => {
      eventSourceRef.current?.close();
      if (typeof window === "undefined") return;
      const source = new EventSource(`/api/progress?jobId=${nextJobId}`);
      let closedByServer = false;

      source.onopen = () => {
        console.debug("[SSE] conexión abierta", { jobId: nextJobId });
      };

      source.onmessage = (message) => {
        try {
          const data = JSON.parse(message.data);
          console.debug("[SSE] mensaje recibido", {
            jobId: nextJobId,
            payload: data,
          });
          handleEvent(data);
        } catch (err) {
          console.error("Error parseando SSE", err);
        }
      };

      source.addEventListener("close", () => {
        closedByServer = true;
        console.debug("[SSE] evento close recibido desde el servidor", {
          jobId: nextJobId,
        });
        source.close();
        eventSourceRef.current = null;
      });

      source.onerror = (event) => {
        const closed =
          closedByServer || source.readyState === EventSource.CLOSED;
        if (closed) {
          console.debug("[SSE] cierre detectado", {
            jobId: nextJobId,
            readyState: source.readyState,
          });
          source.close();
          eventSourceRef.current = null;
          return;
        }

        if (source.readyState === EventSource.CONNECTING) {
          console.debug("[SSE] reconectando", {
            jobId: nextJobId,
            readyState: source.readyState,
          });
          return;
        }

        console.warn("[SSE] error detectado", {
          jobId: nextJobId,
          readyState: source.readyState,
          event,
        });
        source.close();
        eventSourceRef.current = null;
        toast({
          title: "Conexión SSE interrumpida",
          description:
            "Reintentando transmisión en vivo. Si el problema persiste, recarga el comparador.",
          variant: "destructive",
        });
      };

      eventSourceRef.current = source;
    },
    [handleEvent],
  );

  const startJob = useCallback(
    async (payload: StartJobPayload) => {
      try {
        setIsLoading(true);
        setError(null);
        setStatus("pending");
        setExportState({ isExporting: false, format: null });

        const response = await fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error ?? "Error desconocido al iniciar el scraping");
        }

        const data = await response.json();
        if (!data.jobId) {
          throw new Error("La API no devolvió un jobId");
        }
        setJobId(data.jobId);
        subscribeToJob(data.jobId);
        toast({
          title: "Scraping iniciado",
          description: "Los resultados aparecerán en cuanto lleguen los primeros enlaces.",
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        setStatus("failed");
        toast({
          title: "No se pudo iniciar",
          description: message,
          variant: "destructive",
        });
      } finally {
        setIsLoading(false);
      }
    },
    [subscribeToJob],
  );

  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  const exportResults = useCallback(
    async (format: ExportFormat) => {
      if (!results.length) {
        toast({
          title: "Nada para exportar",
          description: "Ejecuta una búsqueda con resultados normalizados antes de exportar.",
        });
        return;
      }

      if (!jobId) {
        toast({
          title: "Job no disponible",
          description: "Repite la búsqueda para regenerar el identificador y volver a exportar.",
          variant: "destructive",
        });
        return;
      }

      setExportState({ isExporting: true, format });

      try {
        const response = await fetch("/api/pricewise/export", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId, format }),
        });

        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error ?? "No se pudo completar la exportación");
        }

        let blob: Blob;
        let filename = `pricewise-${Date.now()}`;

        if (format === "excel") {
          const buffer = await response.arrayBuffer();
          blob = new Blob([buffer], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          });
          filename += ".xlsx";
        } else if (format === "csv") {
          const text = await response.text();
          blob = new Blob([text], { type: "text/csv;charset=utf-8;" });
          filename += ".csv";
        } else {
          const text = await response.text();
          blob = new Blob([text], { type: "application/json" });
          filename += ".json";
        }

        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        toast({
          title: "Exportación completada",
          description: `Archivo ${format.toUpperCase()} generado correctamente.`,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        toast({
          title: "Exportación fallida",
          description: message,
          variant: "destructive",
        });
      } finally {
        setExportState({ isExporting: false, format: null });
      }
    },
    [jobId, results],
  );

  const cancelJob = useCallback(async () => {
    if (!jobId) {
      toast({
        title: "No hay job activo",
        description: "No hay ningún scraping en ejecución para cancelar.",
        variant: "destructive",
      });
      return;
    }

    if (status !== "running" && status !== "pending") {
      toast({
        title: "Job no cancelable",
        description: "El job ya ha finalizado.",
        variant: "destructive",
      });
      return;
    }

    try {
      const response = await fetch("/api/search/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error ?? "Error desconocido al cancelar");
      }

      toast({
        title: "Job cancelado",
        description: "El scraping ha sido cancelado exitosamente.",
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      toast({
        title: "Error al cancelar",
        description: message,
        variant: "destructive",
      });
    }
  }, [jobId, status]);

  return {
    jobId,
    status,
    snapshot,
    progress,
    results,
    logs,
    isLoading,
    error,
    startJob,
    reset,
    cancelJob,
    exportResults,
    exportState,
  };
}
