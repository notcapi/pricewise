"use client";

import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { type StartJobPayload } from "@/hooks/use-scrape-job";
import { DEFAULT_MARKET, MARKET_OPTIONS } from "@/lib/pricewise/markets";

const defaultValues: StartJobPayload = {
  query: "creatina monohidratada 1kg",
  maxPages: 8,
  depth: 1,
  waitBetweenMs: 1200,
  useHeadless: false,
  useProxy: false,
  allowedDomainPattern: "",
  market: DEFAULT_MARKET,
  useVerifiedStoresOnly: false,
};

const hints = [
  "Scraping responsable con rate limiting configurable.",
  "Normalización automática de precios, moneda y stock.",
  "Playwright opcional para tiendas con contenido dinámico.",
];

type SearchFormProps = {
  onSubmit: (payload: StartJobPayload) => void;
  onReset: () => void;
  isLoading: boolean;
  status: "idle" | "pending" | "running" | "completed" | "failed";
};

export function SearchForm({ onSubmit, onReset, isLoading, status }: SearchFormProps) {
  const [values, setValues] = useState<StartJobPayload>({ ...defaultValues });

  const handleChange = <K extends keyof StartJobPayload>(key: K, value: StartJobPayload[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit(values);
  };

  return (
    <Card className="border-none bg-card/70 backdrop-blur">
      <CardHeader className="pb-4">
        <h2 className="text-2xl font-semibold leading-none tracking-tight">Configura tu captura PriceWise</h2>
        <CardDescription>
          Introduce el producto o categoría y ajusta los límites para comparar únicamente las tiendas relevantes.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="grid gap-6" onSubmit={handleSubmit}>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="query">Producto o palabra clave</Label>
              <Input
                id="query"
                placeholder="Ej. creatina monohidratada 1kg"
                value={values.query}
                onChange={(event) => handleChange("query", event.target.value)}
                required
                minLength={3}
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="market">Mercado objetivo</Label>
              <div className="relative">
                <select
                  id="market"
                  value={values.market}
                  onChange={(event) => handleChange("market", event.target.value as StartJobPayload["market"])}
                  className="flex h-10 w-full appearance-none items-center rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
                >
                  {MARKET_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">
                  v
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Establece idioma, moneda y configuración regional de búsqueda.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="maxPages">Máximo de URLs</Label>
              <Input
                id="maxPages"
                type="number"
                min={1}
                max={30}
                value={values.maxPages}
                onChange={(event) => handleChange("maxPages", Number(event.target.value))}
              />
              <p className="text-xs text-muted-foreground">
                Limita cuántos resultados orgánicos se procesan por lote.
              </p>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="waitBetweenMs">Tiempo entre peticiones (ms)</Label>
              <Input
                id="waitBetweenMs"
                type="number"
                min={0}
                max={10000}
                step={100}
                value={values.waitBetweenMs}
                onChange={(event) => handleChange("waitBetweenMs", Number(event.target.value))}
              />
              <p className="text-xs text-muted-foreground">
                Evita bloqueos modulando el ritmo (por defecto 1200 ms).
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="depth">Profundidad (experimental)</Label>
              <Input
                id="depth"
                type="number"
                min={1}
                max={3}
                value={values.depth}
                onChange={(event) => handleChange("depth", Number(event.target.value))}
              />
              <p className="text-xs text-muted-foreground">
                Profundidad &gt; 1 seguirá enlaces internos (Beta) para fichas relacionadas.
              </p>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="allowedDomainPattern">Patrón de dominio (opcional)</Label>
              <Input
                id="allowedDomainPattern"
                placeholder="Ej: (amazon\\.es|pccomponentes\\.com)$"
                value={values.allowedDomainPattern ?? ""}
                onChange={(event) => handleChange("allowedDomainPattern", event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Expresión regular para filtrar dominios específicos (avanzado).
              </p>
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="notes">Notas o checklist</Label>
            <Textarea
              id="notes"
              placeholder="Añade alertas de precio, variantes a monitorizar o contactos de proveedores."
              rows={3}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-lg border border-dashed p-3">
              <div>
                <Label htmlFor="verifiedStores">Solo tiendas verificadas</Label>
                <p id="verified-stores-description" className="text-xs text-muted-foreground">
                  Limita resultados a tiendas conocidas del mercado seleccionado.
                </p>
              </div>
              <Switch
                id="verifiedStores"
                checked={values.useVerifiedStoresOnly ?? false}
                onCheckedChange={(checked) => handleChange("useVerifiedStoresOnly", checked)}
                aria-label="Solo tiendas verificadas"
                aria-describedby="verified-stores-description"
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-dashed p-3">
              <div>
                <Label htmlFor="headless">Forzar Playwright</Label>
                <p id="headless-description" className="text-xs text-muted-foreground">
                  Activa cuando la tienda renderiza precios vía JavaScript o detecta bots fácilmente.
                </p>
              </div>
              <Switch
                id="headless"
                checked={values.useHeadless}
                onCheckedChange={(checked) => handleChange("useHeadless", checked)}
                aria-label="Forzar Playwright"
                aria-describedby="headless-description"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-lg border border-dashed p-3">
              <div>
                <Label htmlFor="proxy">Proxy HTTP/S</Label>
                <p id="proxy-description" className="text-xs text-muted-foreground">
                  Conecta tu pool corporativo para balancear solicitudes entre regiones.
                </p>
              </div>
              <Switch
                id="proxy"
                checked={values.useProxy}
                onCheckedChange={(checked) => handleChange("useProxy", checked)}
                aria-label="Proxy HTTP/S"
                aria-describedby="proxy-description"
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-dashed p-3 opacity-50">
              <div>
                <Label>Espacio reservado</Label>
                <p className="text-xs text-muted-foreground">
                  Configuración adicional disponible próximamente.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {hints.map((hint) => (
              <Badge key={hint} variant="secondary">
                {hint}
              </Badge>
            ))}
          </div>

          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={isLoading}>
              {isLoading ? "Buscando..." : "Lanzar comparativa"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setValues({ ...defaultValues });
                onReset();
              }}
            >
              Reiniciar búsqueda
            </Button>
            {status === "completed" && (
              <Badge variant="success">Job completado</Badge>
            )}
            {status === "failed" && (
              <Badge variant="destructive">Job con incidencias</Badge>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
