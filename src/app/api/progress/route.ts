import { NextRequest } from "next/server";

import { jobManager } from "@/lib/jobs";
import { type JobEvent } from "@/lib/types";

const encoder = new TextEncoder();

const formatEvent = (event: JobEvent) =>
  encoder.encode(`data: ${JSON.stringify(event)}\n\n`);

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const jobId = searchParams.get("jobId");

  if (!jobId) {
    return new Response(JSON.stringify({ error: "Se requiere jobId" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const job = jobManager.getJob(jobId);
  if (!job) {
    return new Response(JSON.stringify({ error: "Job no encontrado" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const initialSnapshot: JobEvent = {
        type: "full",
        payload: { ...job },
      };

      console.log("[SSE] iniciando stream", { jobId });

      controller.enqueue(formatEvent(initialSnapshot));

      if (job.status === "completed" || job.status === "failed") {
        console.log("[SSE] job ya finalizado, cerrando stream", {
          jobId,
          status: job.status,
        });
        controller.enqueue(encoder.encode("event: close\n\n"));
        controller.close();
        return;
      }

      const unsubscribe = jobManager.subscribe(jobId, (event) => {
        console.log("[SSE] evento emitido", { jobId, event });
        controller.enqueue(formatEvent(event));
        if (
          event.type === "status" &&
          (event.payload.status === "completed" || event.payload.status === "failed")
        ) {
          console.log("[SSE] job alcanzó estado terminal, cerrando stream", {
            jobId,
            status: event.payload.status,
          });
          controller.enqueue(formatEvent({
            type: "full",
            payload: { ...jobManager.getJob(jobId)! },
          }));
          controller.enqueue(encoder.encode("event: close\n\n"));
          unsubscribe();
          controller.close();
        }
      });

      const abortSignal = request.signal;
      abortSignal.addEventListener("abort", () => {
        console.log("[SSE] stream abortado por el cliente", { jobId });
        unsubscribe();
        controller.close();
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
