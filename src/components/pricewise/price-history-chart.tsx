"use client";

import { useMemo } from "react";

import {
  Chart as ChartJS,
  CategoryScale,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
  Legend,
  Filler,
  type ChartDataset,
  type TooltipItem,
} from "chart.js";
import { Line } from "react-chartjs-2";
import { TrendingDown, TrendingUp } from "lucide-react";

import { resolveMarket } from "@/lib/pricewise/markets";
import type { PricewiseProduct } from "@/lib/pricewise/types";
import { Badge } from "@/components/ui/badge";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler
);

// Modern color palette with gradients
const CHART_COLORS = [
  {
    border: "rgb(59, 130, 246)", // blue-500
    background: "rgba(59, 130, 246, 0.1)",
    gradient: { start: "rgba(59, 130, 246, 0.4)", end: "rgba(59, 130, 246, 0.02)" },
  },
  {
    border: "rgb(16, 185, 129)", // emerald-500
    background: "rgba(16, 185, 129, 0.1)",
    gradient: { start: "rgba(16, 185, 129, 0.4)", end: "rgba(16, 185, 129, 0.02)" },
  },
  {
    border: "rgb(236, 72, 153)", // pink-500
    background: "rgba(236, 72, 153, 0.1)",
    gradient: { start: "rgba(236, 72, 153, 0.4)", end: "rgba(236, 72, 153, 0.02)" },
  },
  {
    border: "rgb(139, 92, 246)", // violet-500
    background: "rgba(139, 92, 246, 0.1)",
    gradient: { start: "rgba(139, 92, 246, 0.4)", end: "rgba(139, 92, 246, 0.02)" },
  },
  {
    border: "rgb(249, 115, 22)", // orange-500
    background: "rgba(249, 115, 22, 0.1)",
    gradient: { start: "rgba(249, 115, 22, 0.4)", end: "rgba(249, 115, 22, 0.02)" },
  },
  {
    border: "rgb(14, 165, 233)", // sky-500
    background: "rgba(14, 165, 233, 0.1)",
    gradient: { start: "rgba(14, 165, 233, 0.4)", end: "rgba(14, 165, 233, 0.02)" },
  },
  {
    border: "rgb(245, 158, 11)", // amber-500
    background: "rgba(245, 158, 11, 0.1)",
    gradient: { start: "rgba(245, 158, 11, 0.4)", end: "rgba(245, 158, 11, 0.02)" },
  },
  {
    border: "rgb(239, 68, 68)", // red-500
    background: "rgba(239, 68, 68, 0.1)",
    gradient: { start: "rgba(239, 68, 68, 0.4)", end: "rgba(239, 68, 68, 0.02)" },
  },
];

type PriceHistoryChartProps = {
  products: PricewiseProduct[];
};

const formatPrice = (price: number, currency?: string) => {
  if (!currency) return price.toFixed(2);
  const formatter = new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return formatter.format(price);
};

const calculatePriceChange = (history: Array<{ price: number; timestamp: string }>) => {
  if (history.length < 2) return null;
  const sortedHistory = [...history].sort((a, b) =>
    new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
  const firstPrice = sortedHistory[0].price;
  const lastPrice = sortedHistory[sortedHistory.length - 1].price;
  const change = lastPrice - firstPrice;
  const changePercent = (change / firstPrice) * 100;
  return { change, changePercent, isIncrease: change > 0 };
};

export function PriceHistoryChart({ products }: PriceHistoryChartProps) {
  const chartData = useMemo(() => {
    const priceEntries = products.flatMap((product) =>
      product.priceHistory.map((entry) => entry.timestamp)
    );
    const uniqueTimestamps = Array.from(new Set(priceEntries)).sort();

    const labels = uniqueTimestamps;

    const datasets = products.map(
      (product, index): ChartDataset<"line", Array<number | null>> & { currency?: string; store?: string } => {
        const colorScheme = CHART_COLORS[index % CHART_COLORS.length];

        return {
          label: `${product.store} · ${product.productName}`,
          data: labels.map((timestamp) => {
            const entry = product.priceHistory.find((item) => item.timestamp === timestamp);
            return entry?.price ?? null;
          }),
          borderColor: colorScheme.border,
          backgroundColor: (context) => {
            const ctx = context.chart.ctx;
            const gradient = ctx.createLinearGradient(0, 0, 0, context.chart.height);
            gradient.addColorStop(0, colorScheme.gradient.start);
            gradient.addColorStop(1, colorScheme.gradient.end);
            return gradient;
          },
          fill: true,
          cubicInterpolationMode: "monotone" as const,
          tension: 0.4,
          spanGaps: true,
          pointRadius: 5,
          pointHoverRadius: 7,
          pointBackgroundColor: colorScheme.border,
          pointBorderColor: "#ffffff",
          pointBorderWidth: 2,
          pointHoverBorderWidth: 3,
          borderWidth: 3,
          currency: product.currency ?? resolveMarket(product.market).currency,
          store: product.store,
        };
      }
    );

    const hasData = datasets.some((dataset) =>
      dataset.data.some((value) => value !== null)
    );

    // Calculate price stats for each product
    const priceStats = products.map((product) => {
      const validHistory = product.priceHistory.filter((h) => h.price !== null);
      if (validHistory.length === 0) return null;

      const prices = validHistory.map((h) => h.price);
      const currentPrice = prices[prices.length - 1];
      const minPrice = Math.min(...prices);
      const maxPrice = Math.max(...prices);
      const avgPrice = prices.reduce((sum, p) => sum + p, 0) / prices.length;
      const priceChange = calculatePriceChange(validHistory);

      return {
        store: product.store,
        currentPrice,
        minPrice,
        maxPrice,
        avgPrice,
        priceChange,
        currency: product.currency ?? resolveMarket(product.market).currency,
      };
    }).filter(Boolean);

    return {
      labels,
      datasets,
      hasData,
      priceStats,
    };
  }, [products]);

  if (!chartData.hasData) {
    return (
      <div className="flex h-full flex-col items-center justify-center rounded-lg border-2 border-dashed bg-muted/20 p-8 text-center">
        <div className="mb-4 rounded-full bg-muted p-4">
          <TrendingUp className="h-12 w-12 text-muted-foreground" />
        </div>
        <p className="mb-2 text-lg font-semibold text-foreground">
          Histórico de precios vacío
        </p>
        <p className="max-w-md text-sm text-muted-foreground">
          Aún no hay suficientes observaciones de precio para graficar un histórico.
          Ejecuta nuevas búsquedas periódicamente para construir la serie temporal y detectar tendencias.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Price Statistics Cards */}
      {chartData.priceStats.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          {chartData.priceStats.map((stat, index) => {
            if (!stat) return null;
            const colorScheme = CHART_COLORS[index % CHART_COLORS.length];

            return (
              <div
                key={stat.store}
                className="rounded-lg border p-3"
                style={{
                  borderColor: colorScheme.border,
                  backgroundColor: colorScheme.background,
                }}
              >
                <div className="mb-1 flex items-center justify-between">
                  <p className="truncate text-xs font-medium text-muted-foreground">
                    {stat.store}
                  </p>
                  {stat.priceChange && (
                    <Badge
                      variant={stat.priceChange.isIncrease ? "destructive" : "success"}
                      className="h-5 gap-1 text-[10px]"
                    >
                      {stat.priceChange.isIncrease ? (
                        <TrendingUp className="h-3 w-3" />
                      ) : (
                        <TrendingDown className="h-3 w-3" />
                      )}
                      {Math.abs(stat.priceChange.changePercent).toFixed(1)}%
                    </Badge>
                  )}
                </div>
                <p className="text-lg font-bold" style={{ color: colorScheme.border }}>
                  {formatPrice(stat.currentPrice, stat.currency)}
                </p>
                <div className="mt-2 flex justify-between text-[10px] text-muted-foreground">
                  <span>Min: {formatPrice(stat.minPrice, stat.currency)}</span>
                  <span>Max: {formatPrice(stat.maxPrice, stat.currency)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Chart */}
      <div className="relative h-[280px] overflow-hidden rounded-lg border bg-background p-3">
        <div className="h-full w-full">
          <Line
            data={{ labels: chartData.labels, datasets: chartData.datasets }}
            options={{
              responsive: true,
              maintainAspectRatio: false,
            interaction: {
              mode: "index",
              intersect: false,
            },
            plugins: {
              legend: {
                display: true,
                position: "bottom",
                labels: {
                  usePointStyle: true,
                  pointStyle: "circle",
                  padding: 10,
                  font: {
                    size: 11,
                    weight: "normal",
                  },
                  color: "rgb(100, 116, 139)", // slate-500
                },
              },
              tooltip: {
                enabled: true,
                backgroundColor: "rgba(0, 0, 0, 0.9)",
                titleColor: "#ffffff",
                bodyColor: "#ffffff",
                borderColor: "rgba(255, 255, 255, 0.1)",
                borderWidth: 1,
                padding: 12,
                cornerRadius: 8,
                displayColors: true,
                callbacks: {
                  title: (context: TooltipItem<"line">[]) => {
                    const index = context[0].dataIndex;
                    const iso = chartData.labels[index];
                    return new Date(iso).toLocaleString("es-ES", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    });
                  },
                  label: (context: TooltipItem<"line">) => {
                    const dataset = context.dataset as unknown as { currency?: string; store?: string };
                    const currency = dataset.currency;
                    const value =
                      context.parsed.y === null || Number.isNaN(context.parsed.y)
                        ? "Sin dato"
                        : formatPrice(context.parsed.y, currency);
                    return `${dataset.store}: ${value}`;
                  },
                },
              },
            },
            scales: {
              x: {
                ticks: {
                  callback: (value: string | number) => {
                    const index = typeof value === "number" ? value : Number(value);
                    const iso = chartData.labels[index];
                    return new Date(iso).toLocaleDateString("es-ES", {
                      day: "2-digit",
                      month: "short",
                    });
                  },
                  color: "rgb(148, 163, 184)", // slate-400
                  font: {
                    size: 11,
                  },
                  maxRotation: 0,
                  autoSkip: true,
                  autoSkipPadding: 20,
                },
                grid: {
                  display: false,
                },
                border: {
                  display: false,
                },
              },
              y: {
                beginAtZero: false,
                ticks: {
                  color: "rgb(148, 163, 184)", // slate-400
                  font: {
                    size: 11,
                  },
                  callback: (value: string | number) => {
                    const numValue = typeof value === "string" ? parseFloat(value) : value;
                    return numValue.toFixed(0);
                  },
                },
                grid: {
                  color: "rgba(148, 163, 184, 0.08)",
                  lineWidth: 1,
                },
                border: {
                  display: false,
                  dash: [5, 5],
                },
              },
            },
          }}
        />
        </div>
      </div>
    </div>
  );
}
