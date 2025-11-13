"use client";

import { useMemo } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { ExportFormat } from "@/lib/pricewise/types";

type ExportModalProps = {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  onSelect: (format: ExportFormat) => void;
  isExporting: boolean;
  currentFormat: ExportFormat | null;
};

const OPTIONS: Array<{
  format: ExportFormat;
  title: string;
  description: string;
}> = [
  {
    format: "csv",
    title: "CSV (compatibilidad universal)",
    description: "Ideal para importar en Google Sheets, Airtable o pandas.",
  },
  {
    format: "excel",
    title: "Excel (.xlsx)",
    description: "Incluye formato enriquecido y destaca el mejor precio.",
  },
  {
    format: "json",
    title: "JSON estructurado",
    description: "Para integraciones técnicas y automatizaciones via API.",
  },
];

export function ExportModal({
  open,
  onOpenChange,
  onSelect,
  isExporting,
  currentFormat,
}: ExportModalProps) {
  const currentLabel = useMemo(() => {
    if (!currentFormat) return null;
    const option = OPTIONS.find((item) => item.format === currentFormat);
    return option?.title ?? null;
  }, [currentFormat]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Exportar resultados</DialogTitle>
          <DialogDescription>
            Descarga el comparativo de PriceWise con los campos normalizados listo para compartir o conectar con tu stack.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          {OPTIONS.map((option) => (
            <Button
              key={option.format}
              type="button"
              variant="outline"
              disabled={isExporting}
              className={cn(
                "items-start justify-start gap-3 py-3 text-left",
                currentFormat === option.format
                  ? "border-primary bg-primary/5 text-primary"
                  : "",
              )}
              onClick={() => onSelect(option.format)}
            >
              <span className="text-base font-medium">{option.title}</span>
              <span className="text-xs text-muted-foreground">
                {option.description}
              </span>
            </Button>
          ))}
        </div>

        {isExporting ? (
          <div className="mt-4 space-y-2 rounded-lg border border-dashed p-4">
            <p className="text-sm font-medium text-foreground">
              Preparando {currentLabel ?? "exportación"}…
            </p>
            <p className="text-xs text-muted-foreground">
              Generando dataset normalizado y empaquetando el archivo. Este proceso es síncrono y dura solo unos segundos.
            </p>
            <Progress value={85} />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
