import type { ProductExportRow } from "@/lib/pricewise/types";

export const buildJson = (rows: ProductExportRow[]): string =>
  JSON.stringify(
    rows.map((row) => {
      const { id, ...rest } = row;
      void id;
      return rest;
    }),
    null,
    2,
  );
