"use client";

import { useEffect, useMemo, useState } from "react";

import { ExportModal } from "@/components/pricewise/export-modal";
import type { ExportFormat } from "@/lib/pricewise/types";
import {
  PriceComparisonTable,
  type SortKey,
} from "@/components/pricewise/price-comparison-table";
import { PriceHistoryChart } from "@/components/pricewise/price-history-chart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { toast } from "@/components/ui/use-toast";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { type JobLogEntry, type ScrapedPage } from "@/lib/types";
import {
  extractProductsFromResults,
  flagBestPrices,
} from "@/lib/pricewise/transform";
import { resolveMarket } from "@/lib/pricewise/markets";
import type { PricewiseProduct } from "@/lib/pricewise/types";

type ExportState = {
  isExporting: boolean;
  format: ExportFormat | null;
};

type ResultsViewProps = {
  status: "idle" | "pending" | "running" | "completed" | "failed";
  progress: {
    processed: number;
    succeeded: number;
    skipped: number;
    failed: number;
    totalCandidates: number;
  };
  results: ScrapedPage[];
  logs: JobLogEntry[];
  onExport: (format: ExportFormat) => void | Promise<void>;
  onCancel: () => void | Promise<void>;
  exportState: ExportState;
};

const statusCopy: Record<
ResultsViewProps["status"],
{ label: string; variant: "default" | "secondary" | "success" | "warning" | "destructive" }
> = {
  idle: { label: "Esperando consulta", variant: "secondary" },
  pending: { label: "Preparando scraping", variant: "secondary" },
  running: { label: "Recolectando", variant: "warning" },
  completed: { label: "Completado", variant: "success" },
  failed: { label: "Con errores", variant: "destructive" },
};

const formatPrice = (price: number | null, currency: string | null) => {
  if (price === null) return "Sin dato";
  const formatter = new Intl.NumberFormat("es-ES", {
    style: currency ? "currency" : "decimal",
    currency: currency ?? undefined,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return formatter.format(price);
};

const computeInsights = (products: PricewiseProduct[]) => {
  const uniqueStores = new Set(products.map((product) => product.store));
  const priced = products.filter(
    (product) => typeof product.price === "number" && product.price !== null,
  );
  const minProduct = priced.reduce<PricewiseProduct | null>((acc, product) => {
    if (!acc) return product;
    if (product.price === null) return acc;
    if (acc.price === null) return product;
    return product.price < acc.price ? product : acc;
  }, null);

  const averagePrice =
    priced.length > 0
      ? priced.reduce((sum, product) => sum + (product.price ?? 0), 0) /
      priced.length
      : null;

  const firstMarket = products[0] ? resolveMarket(products[0].market) : null;

  return {
    storeCount: uniqueStores.size,
    pricedCount: priced.length,
    minProduct,
    averagePrice,
    market: firstMarket,
  };
};

export function ResultsView({
  status,
  progress,
  results,
  logs,
  onExport,
  onCancel,
  exportState,
}: ResultsViewProps) {
  const percent = useMemo(() => {
    if (!progress.totalCandidates) return 0;
    return Math.round((progress.processed / progress.totalCandidates) * 100);
  }, [progress]);

  const products = useMemo(
    () => flagBestPrices(extractProductsFromResults(results)),
    [results],
  );

  const [sortKey, setSortKey] = useState<SortKey>("price");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const sortedProducts = useMemo(() => {
    const list = [...products];
    list.sort((a, b) => {
      const direction = sortDirection === "asc" ? 1 : -1;
      switch (sortKey) {
        case "price": {
          const priceA = a.price ?? Number.POSITIVE_INFINITY;
          const priceB = b.price ?? Number.POSITIVE_INFINITY;
          return priceA > priceB ? direction : priceA < priceB ? -direction : 0;
        }
        case "store": {
          return a.store.localeCompare(b.store) * direction;
        }
        case "rating": {
          const ratingA = a.rating ?? -1;
          const ratingB = b.rating ?? -1;
          return ratingA > ratingB ? direction : ratingA < ratingB ? -direction : 0;
        }
        default:
          return 0;
      }
    });
    return list;
  }, [products, sortDirection, sortKey]);

  useEffect(() => {
    if (!sortedProducts.length) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !sortedProducts.some((product) => product.id === selectedId)) {
      setSelectedId(sortedProducts[0].id);
    }
  }, [sortedProducts, selectedId]);

  const selectedProduct = useMemo(
    () => sortedProducts.find((product) => product.id === selectedId) ?? null,
    [sortedProducts, selectedId],
  );

  const insights = useMemo(() => computeInsights(products), [products]);
  const productsWithHistory = useMemo(
    () => products.filter((product) => product.priceHistory.length > 0),
    [products],
  );

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortDirection("asc");
  };

  useEffect(() => {
    if (!exportState.isExporting && exportState.format === null && exportModalOpen) {
      setExportModalOpen(false);
    }
  }, [exportState.format, exportState.isExporting, exportModalOpen]);

  const canExport = products.length > 0 && !exportState.isExporting;

  return (
    <TooltipProvider>
      <div className="grid gap-6">
        <Card>
        <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-lg font-semibold">Progreso del job</h2>
            <p className="text-sm text-muted-foreground">
              Monitoriza el scraper en tiempo real y exporta cuando tengas un conjunto consistente.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={statusCopy[status].variant}>
              {statusCopy[status].label}
            </Badge>
            {(status === "running" || status === "pending") && (
              <Button
                variant="destructive"
                size="sm"
                onClick={() => onCancel()}
              >
                <span role="img" aria-hidden className="mr-2">⏹</span>
                Cancelar
              </Button>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (!canExport) {
                      toast({
                        title: "Exportación no disponible",
                        description: "Asegúrate de tener resultados normalizados antes de exportar.",
                      });
                      return;
                    }
                    if (status === "running") {
                      toast({
                        title: "Exportación parcial",
                        description: "El scraping sigue en curso; se exportará la información disponible hasta ahora.",
                      });
                    }
                    setExportModalOpen(true);
                  }}
                  disabled={!canExport}
                  aria-describedby={!canExport ? "export-disabled-reason" : undefined}
                >
                  <span role="img" aria-hidden className="mr-2">📤</span>
                  Exportar
                </Button>
              </TooltipTrigger>
              {!canExport && (
                <TooltipContent id="export-disabled-reason">
                  <p>Espera a que se completen los resultados para exportar</p>
                </TooltipContent>
              )}
            </Tooltip>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Progress
              value={percent}
              aria-label="Progreso de scraping"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              aria-live="polite"
              aria-atomic="true"
            />
            <div
              className="mt-3 grid gap-2 text-sm text-muted-foreground md:grid-cols-5"
              role="status"
              aria-live="polite"
            >
              <span>Procesados: {progress.processed}</span>
              <span className="text-emerald-600">OK: {progress.succeeded}</span>
              <span className="text-amber-600">Saltados: {progress.skipped}</span>
              <span className="text-red-600">Errores: {progress.failed}</span>
              <span>Total previstos: {progress.totalCandidates}</span>
            </div>
          </div>

          <div className="grid gap-3 rounded-lg border border-dashed bg-muted/40 p-4 text-sm text-muted-foreground md:grid-cols-4">
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Mercado activo</p>
              <p className="text-xl font-semibold text-foreground">
                {insights.market ? `${insights.market.label}` : "Sin definir"}
              </p>
              {insights.market ? (
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  Moneda base · {insights.market.currency}
                </p>
              ) : null}
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Tiendas comparadas</p>
              <p className="text-xl font-semibold text-foreground">
                {insights.storeCount}
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Precio medio</p>
              <p className="text-xl font-semibold text-foreground">
                {insights.averagePrice !== null
                  ? formatPrice(
                      insights.averagePrice,
                      insights.minProduct?.currency ?? insights.market?.currency ?? null,
                    )
                  : "Sin dato"}
              </p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Mejor oferta detectada</p>
              <p className="text-xl font-semibold text-foreground">
                {insights.minProduct
                  ? formatPrice(
                      insights.minProduct.price,
                      insights.minProduct.currency ?? insights.market?.currency ?? null,
                    )
                  : "Sin dato"}
              </p>
              {insights.minProduct ? (
                <p className="text-xs text-muted-foreground">
                  {insights.minProduct.store} · Actualizado {new Date(insights.minProduct.lastUpdated).toLocaleString()}
                </p>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      {products.length ? (
        <div className="grid gap-5 lg:grid-cols-[3.4fr_1fr] xl:grid-cols-[3.6fr_1fr]">
          <div className="space-y-4">
            <PriceComparisonTable
              products={sortedProducts}
              sortKey={sortKey}
              sortDirection={sortDirection}
              onSort={handleSort}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />

            <Card>
              <CardHeader className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-semibold">Histórico de precios</h3>
                  <p className="text-xs text-muted-foreground">
                    Se alimenta con cada observación guardada en PriceWise.
                  </p>
                </div>
              </CardHeader>
              <CardContent>
                <PriceHistoryChart products={productsWithHistory} />
              </CardContent>
            </Card>
          </div>

          <Card className="sticky top-6 h-fit">
            <CardHeader>
              <h3 className="text-base font-semibold">Detalle del producto</h3>
            </CardHeader>
            <CardContent>
              {selectedProduct ? (
                <div className="space-y-5">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-semibold leading-tight">
                        {selectedProduct.productName}
                      </h3>
                      {selectedProduct.bestPrice ? (
                        <Badge variant="success" className="uppercase tracking-wide">
                          Mejor precio
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {selectedProduct.store}
                      {selectedProduct.seller &&
                        selectedProduct.seller !== selectedProduct.store
                        ? ` · Vendido por ${selectedProduct.seller}`
                        : ""}
                    </p>
                  </div>

                  {selectedProduct.image ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={selectedProduct.image}
                      alt={selectedProduct.productName}
                      className="h-40 w-full rounded-lg object-cover"
                      loading="lazy"
                    />
                  ) : null}

                  <div className="grid gap-3 rounded-lg bg-muted/40 p-3">
                    <div>
                      <p className="text-xs uppercase tracking-wide text-muted-foreground">
                        Precio actual
                      </p>
                      <p className="text-2xl font-semibold text-foreground">
                        {formatPrice(selectedProduct.price, selectedProduct.currency)}
                      </p>
                    </div>
                    <div className="grid gap-2 text-xs text-muted-foreground">
                      <div className="flex justify-between">
                        <span>Disponibilidad</span>
                        <span className="font-medium text-foreground">
                          {selectedProduct.availability ?? "Sin dato"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Valoración</span>
                        <span className="font-medium text-foreground">
                          {selectedProduct.rating !== null
                            ? `${selectedProduct.rating.toFixed(1)} (${selectedProduct.reviewCount ?? "—"} reseñas)`
                            : "Sin dato"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Peso neto</span>
                        <span className="font-medium text-foreground">
                          {selectedProduct.weightGrams
                            ? `${selectedProduct.weightGrams} g`
                            : "Sin dato"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <dl className="grid gap-2 text-xs text-muted-foreground">
                    <div className="flex justify-between">
                      <dt>Marca</dt>
                      <dd className="font-medium text-foreground">
                        {selectedProduct.brand ?? "No especificada"}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Categoría</dt>
                      <dd className="font-medium text-foreground">
                        {selectedProduct.category ?? "No detectada"}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Actualización</dt>
                      <dd className="font-medium text-foreground">
                        {new Date(selectedProduct.lastUpdated).toLocaleString()}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>URL</dt>
                      <dd>
                        <a
                          href={selectedProduct.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-primary hover:underline"
                        >
                          Abrir ficha
                        </a>
                      </dd>
                    </div>
                  </dl>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Últimas observaciones
                    </p>
                    <div className="space-y-2 rounded-lg border border-dashed p-3">
                      {selectedProduct.priceHistory.slice(0, 5).map((entry) => (
                        <div
                          key={`${entry.timestamp}-${entry.price}`}
                          className="flex justify-between text-xs text-muted-foreground"
                        >
                          <span>{new Date(entry.timestamp).toLocaleString()}</span>
                          <span className="font-medium text-foreground">
                            {formatPrice(entry.price, entry.currency)}
                          </span>
                        </div>
                      ))}
                      {!selectedProduct.priceHistory.length && (
                        <p className="text-xs text-muted-foreground">
                          Ejecuta PriceWise con frecuencia para construir un histórico robusto y activar alertas inteligentes.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Selecciona una fila en la tabla comparativa para revisar su detalle.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      ) : (
        <Card className="border-dashed">
          <CardContent className="py-10 text-center text-muted-foreground">
            Cuando PriceWise detecte productos compatibles verás aquí el comparador con precios normalizados, ratings y disponibilidad.
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <h2 className="text-base font-semibold">Logs en tiempo real</h2>
        </CardHeader>
        <CardContent>
          <div className="max-h-64 space-y-2 overflow-auto rounded-lg border bg-muted/40 p-3 text-xs">
            {logs.length ? (
              logs.slice(0, 80).map((log, index) => (
                <div
                  key={`${log.timestamp}-${log.url ?? "no-url"}-${index}`}
                  className="leading-relaxed"
                >
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {new Date(log.timestamp).toLocaleTimeString()} · {log.level.toUpperCase()}
                  </span>
                  <p className="text-muted-foreground">{log.message}</p>
                  {log.url ? (
                    <a
                      href={log.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline"
                    >
                      {log.url}
                    </a>
                  ) : null}
                </div>
              ))
            ) : (
              <p className="text-muted-foreground">
                Aquí verás avisos de robots.txt, retardos, bloqueos y cualquier incidencia durante el scraping.
              </p>
            )}
          </div>
        </CardContent>
      </Card>

        <ExportModal
          open={exportModalOpen}
          onOpenChange={setExportModalOpen}
          onSelect={(format) => {
            onExport(format);
          }}
          isExporting={exportState.isExporting}
          currentFormat={exportState.format}
        />
      </div>
    </TooltipProvider>
  );
}
