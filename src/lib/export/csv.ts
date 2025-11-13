import { stringify } from "csv-stringify/sync";

import type { ProductExportRow } from "@/lib/pricewise/types";

const COLUMNS = [
  { key: "producto", header: "Producto" },
  { key: "marca", header: "Marca" },
  { key: "pesoGramos", header: "Peso (g)" },
  { key: "tienda", header: "Tienda" },
  { key: "mercado", header: "Mercado" },
  { key: "precio", header: "Precio" },
  { key: "moneda", header: "Moneda" },
  { key: "disponibilidad", header: "Disponibilidad" },
  { key: "valoraciones", header: "Valoraciones" },
  { key: "resenas", header: "Reseñas" },
  { key: "ultimaActualizacion", header: "Última actualización" },
  { key: "url", header: "URL" },
];

export const buildCsv = (rows: ProductExportRow[]): string =>
  stringify(
    rows.map((row) => {
      const { id, ...rest } = row;
      void id;
      return rest;
    }),
    {
      header: true,
      columns: COLUMNS,
    },
  );
