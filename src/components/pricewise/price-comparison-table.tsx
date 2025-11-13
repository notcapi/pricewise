"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { PricewiseProduct } from "@/lib/pricewise/types";
import { cn } from "@/lib/utils";
import { resolveMarket } from "@/lib/pricewise/markets";
import { ExternalLink, Star, TrendingDown, Package, Calendar, Store } from "lucide-react";

export type SortKey = "price" | "store" | "rating";

type PriceComparisonTableProps = {
  products: PricewiseProduct[];
  sortKey: SortKey;
  sortDirection: "asc" | "desc";
  onSort: (key: SortKey) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
};

const formatPrice = (price: number | null, currency: string | null, fallbackCurrency?: string) => {
  if (price === null) return "—";
  const formatter = new Intl.NumberFormat("es-ES", {
    style: currency || fallbackCurrency ? "currency" : "decimal",
    currency: currency ?? fallbackCurrency ?? undefined,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return formatter.format(price);
};

const formatWeight = (value: number | null) => {
  if (!value) return "—";
  if (value >= 1000) return `${(value / 1000).toFixed(2)} kg`;
  return `${value} g`;
};

const SORT_OPTIONS: Array<{ key: SortKey; label: string; icon: React.ReactNode }> = [
  { key: "price", label: "Precio", icon: <TrendingDown className="h-4 w-4" /> },
  { key: "store", label: "Tienda", icon: <Store className="h-4 w-4" /> },
  { key: "rating", label: "Valoración", icon: <Star className="h-4 w-4" /> },
];

export function PriceComparisonTable({
  products,
  sortKey,
  sortDirection,
  onSort,
  selectedId,
  onSelect,
}: PriceComparisonTableProps) {
  const handleSort = (key: SortKey) => {
    onSort(key);
  };

  if (!products.length) {
    return (
      <Card className="border-dashed">
        <CardContent className="flex flex-col items-center justify-center py-16 text-center">
          <Package className="mb-4 h-16 w-16 text-muted-foreground opacity-50" />
          <p className="text-lg font-medium text-foreground">
            No hay productos para comparar
          </p>
          <p className="mt-2 max-w-md text-sm text-muted-foreground">
            Aún no hay productos normalizados para comparar. Ejecuta una búsqueda o revisa los dominios permitidos.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Sort Controls */}
      <Card className="bg-muted/30">
        <CardContent className="flex flex-wrap items-center gap-2 py-3">
          <span className="text-sm font-medium text-muted-foreground">Ordenar por:</span>
          {SORT_OPTIONS.map((option) => {
            const active = sortKey === option.key;
            return (
              <Button
                key={option.key}
                variant={active ? "default" : "outline"}
                size="sm"
                onClick={() => handleSort(option.key)}
                className={cn(
                  "gap-2 transition-all",
                  active && "shadow-md"
                )}
              >
                {option.icon}
                {option.label}
                {active && (
                  <span className="ml-1 text-xs">
                    {sortDirection === "asc" ? "↑" : "↓"}
                  </span>
                )}
              </Button>
            );
          })}
        </CardContent>
      </Card>

      {/* Product Cards Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-1">
        {products.map((product) => {
          const isSelected = selectedId === product.id;
          const hasImage = Boolean(product.image);

          return (
            <Card
              key={product.id}
              className={cn(
                "group relative cursor-pointer overflow-hidden transition-all duration-300 hover:shadow-lg",
                isSelected
                  ? "ring-2 ring-primary shadow-lg scale-[1.02]"
                  : "hover:scale-[1.01]"
              )}
              onClick={() => onSelect(product.id)}
            >
              <CardContent className="p-0">
                <div className="grid gap-4 md:grid-cols-[180px_1fr] lg:grid-cols-[200px_1fr_auto]">
                  {/* Product Image */}
                  <div className="relative aspect-square overflow-hidden bg-gradient-to-br from-muted/50 to-muted md:aspect-auto md:h-full">
                    {hasImage ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={product.image!}
                        alt={product.productName}
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
                        loading="lazy"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center">
                        <Package className="h-16 w-16 text-muted-foreground/30" />
                      </div>
                    )}

                    {/* Best Price Badge Overlay */}
                    {product.bestPrice && (
                      <div className="absolute left-2 top-2">
                        <Badge variant="success" className="shadow-lg backdrop-blur-sm">
                          <TrendingDown className="mr-1 h-3 w-3" />
                          Mejor precio
                        </Badge>
                      </div>
                    )}
                  </div>

                  {/* Product Info */}
                  <div className="flex flex-col justify-between gap-3 p-4 lg:p-5">
                    {/* Header */}
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 space-y-1">
                          <h3 className="line-clamp-2 text-lg font-semibold leading-tight text-foreground">
                            {product.productName}
                          </h3>
                          <p className="text-sm text-muted-foreground">
                            {product.brand ?? "Marca no disponible"}
                          </p>
                        </div>
                      </div>

                      {/* Store Info */}
                      <div className="flex items-center gap-2 text-sm">
                        <Store className="h-4 w-4 text-muted-foreground" />
                        <span className="font-medium text-foreground">{product.store}</span>
                        {product.seller && product.seller !== product.store && (
                          <span className="text-muted-foreground">
                            · Vendido por {product.seller}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Metrics Grid */}
                    <div className="grid grid-cols-2 gap-3 rounded-lg bg-muted/40 p-3 text-sm md:grid-cols-4">
                      {/* Rating */}
                      <div className="flex items-center gap-1.5">
                        <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                        <div className="flex flex-col">
                          <span className="text-xs font-medium text-foreground">
                            {product.rating !== null ? product.rating.toFixed(1) : "—"}
                          </span>
                          {product.reviewCount && (
                            <span className="text-[10px] text-muted-foreground">
                              {product.reviewCount} reseñas
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Weight */}
                      <div className="flex items-center gap-1.5">
                        <Package className="h-4 w-4 text-muted-foreground" />
                        <div className="flex flex-col">
                          <span className="text-xs font-medium text-foreground">
                            {formatWeight(product.weightGrams)}
                          </span>
                          <span className="text-[10px] text-muted-foreground">Peso</span>
                        </div>
                      </div>

                      {/* Availability */}
                      <div className="flex flex-col">
                        <span className={cn(
                          "text-xs font-medium",
                          product.availability?.toLowerCase().includes("stock")
                            ? "text-emerald-600"
                            : "text-muted-foreground"
                        )}>
                          {product.availability ?? "Sin dato"}
                        </span>
                        <span className="text-[10px] text-muted-foreground">Disponibilidad</span>
                      </div>

                      {/* Last Updated */}
                      <div className="flex items-center gap-1.5">
                        <Calendar className="h-4 w-4 text-muted-foreground" />
                        <div className="flex flex-col">
                          <span className="text-xs font-medium text-foreground">
                            {new Date(product.lastUpdated).toLocaleDateString()}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            {new Date(product.lastUpdated).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Price & Action */}
                  <div className="flex flex-col items-end justify-between gap-3 border-t bg-gradient-to-br from-background to-muted/20 p-4 md:border-l md:border-t-0 lg:min-w-[200px] lg:p-5">
                    <div className="w-full text-right">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Precio
                      </p>
                      <p className={cn(
                        "mt-1 text-3xl font-bold tracking-tight",
                        product.bestPrice
                          ? "bg-gradient-to-r from-emerald-600 to-emerald-500 bg-clip-text text-transparent"
                          : "text-foreground"
                      )}>
                        {formatPrice(
                          product.price,
                          product.currency,
                          resolveMarket(product.market).currency
                        )}
                      </p>
                    </div>

                    <Button
                      variant={product.bestPrice ? "default" : "outline"}
                      size="sm"
                      className="w-full gap-2 transition-all hover:gap-3"
                      asChild
                      onClick={(e) => e.stopPropagation()}
                    >
                      <a
                        href={product.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Ver oferta
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    </Button>
                  </div>
                </div>
              </CardContent>

              {/* Selection Indicator */}
              {isSelected && (
                <div className="absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-primary via-primary/50 to-primary" />
              )}
            </Card>
          );
        })}
      </div>

      {/* Results Count */}
      <div className="text-center text-sm text-muted-foreground">
        Mostrando {products.length} {products.length === 1 ? "producto" : "productos"}
      </div>
    </div>
  );
}
