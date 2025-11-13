"use client";

import { useMemo } from "react";

import { SearchForm } from "@/components/search-form";
import { ResultsView } from "@/components/results-view";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { useScrapeJob } from "@/hooks/use-scrape-job";

export default function HomePage() {
  const {
    startJob,
    reset,
    cancelJob,
    status,
    progress,
    results,
    logs,
    isLoading,
    exportResults,
    exportState,
  } =
    useScrapeJob();

  const showResults = useMemo(
    () => status !== "idle" || results.length > 0,
    [results.length, status],
  );

  return (
    <main className="mx-auto flex w-full max-w-[1760px] flex-col gap-10 px-2 py-10 md:px-4 lg:px-5">
      <section className="grid gap-4 text-center md:gap-6">
        <Badge variant="secondary" className="mx-auto">PriceWise · Inteligencia de precios responsable</Badge>
        <h1 className="text-balance text-4xl font-semibold tracking-tight md:text-5xl">
          Compara precios en múltiples e-commerce sin romper las reglas
        </h1>
        <p className="mx-auto max-w-2xl text-balance text-muted-foreground">
          PriceWise centraliza metabúsqueda, scraping respetuoso con robots.txt, normalización de fichas y exportaciones profesionales (CSV, JSON, Excel) para tus equipos de compras o growth. Selecciona el mercado (ES/MX/US) para comparar solo tiendas y monedas relevantes.
        </p>
      </section>

      <SearchForm
        onSubmit={startJob}
        onReset={reset}
        isLoading={isLoading}
        status={status}
      />

      {showResults ? (
        <ResultsView
          status={status}
          progress={progress}
          results={results}
          logs={logs}
          onExport={exportResults}
          onCancel={cancelJob}
          exportState={exportState}
        />
      ) : (
        <Card className="border-dashed">
          <CardContent className="py-10 text-center text-muted-foreground">
            Introduce un producto o palabra clave para lanzar el comparador de PriceWise.
          </CardContent>
        </Card>
      )}

      <Card className="bg-muted/20">
        <CardContent className="space-y-3 py-6 text-sm text-muted-foreground">
          <p>
            PriceWise respeta robots.txt, rota user-agents y aplica límites de velocidad configurables. Integra tus proxies, adaptadores de scraping o almacenamiento SQLite/Prisma en <code>src/lib/pricewise</code>.
          </p>
          <p>
            <strong>Nota legal:</strong> comprueba siempre los términos de uso de los sitios web antes de automatizar descargas. Esta demo es para fines educativos y cumple con robots.txt de los sitios analizados.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
