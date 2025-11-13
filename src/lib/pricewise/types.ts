import type { PricewiseMarketCode } from "./markets";

export type PriceObservation = {
  price: number;
  currency: string | null;
  timestamp: string;
  source: string;
  url: string;
};

export type PricewiseProduct = {
  id: string;
  productName: string;
  normalizedName: string;
  brand: string | null;
  weightGrams: number | null;
  store: string;
  market: PricewiseMarketCode;
  price: number | null;
  currency: string | null;
  availability: string | null;
  rating: number | null;
  reviewCount: number | null;
  lastUpdated: string;
  url: string;
  image: string | null;
  seller: string | null;
  category: string | null;
  bestPrice?: boolean;
  priceHistory: PriceObservation[];
};

export type ProductExportRow = {
  id: string;
  producto: string;
  marca: string;
  pesoGramos: number | null;
  tienda: string;
  mercado: string;
  precio: number | null;
  moneda: string | null;
  disponibilidad: string | null;
  valoraciones: number | null;
  resenas: number | null;
  ultimaActualizacion: string;
  url: string;
};

export type ExportFormat = "csv" | "excel" | "json";
