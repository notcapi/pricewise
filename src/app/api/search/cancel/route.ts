import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { jobManager } from "@/lib/jobs";

const cancelSchema = z.object({
  jobId: z.string().min(1, "Job ID es requerido"),
});

export async function POST(request: NextRequest) {
  try {
    const raw = await request.json();
    const { jobId } = cancelSchema.parse(raw);

    const cancelled = jobManager.cancelJob(jobId);

    if (!cancelled) {
      return NextResponse.json(
        {
          error: "No se pudo cancelar el job",
          message: "El job no existe o ya ha finalizado",
        },
        { status: 400 },
      );
    }

    return NextResponse.json({
      success: true,
      message: "Job cancelado exitosamente",
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          error: "Parámetros inválidos",
          details: error.flatten(),
        },
        { status: 400 },
      );
    }

    return NextResponse.json(
      {
        error: "Error cancelando el job",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 },
    );
  }
}
