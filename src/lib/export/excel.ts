import ExcelJS from "exceljs";

import type { PricewiseProduct, ProductExportRow } from "@/lib/pricewise/types";

const HEADERS: Array<{ header: string; key: keyof ProductExportRow }> = [
  { header: "Producto", key: "producto" },
  { header: "Marca", key: "marca" },
  { header: "Peso (g)", key: "pesoGramos" },
  { header: "Tienda", key: "tienda" },
  { header: "Mercado", key: "mercado" },
  { header: "Precio", key: "precio" },
  { header: "Moneda", key: "moneda" },
  { header: "Disponibilidad", key: "disponibilidad" },
  { header: "Valoraciones", key: "valoraciones" },
  { header: "Reseñas", key: "resenas" },
  { header: "Última actualización", key: "ultimaActualizacion" },
  { header: "URL", key: "url" },
];

const headerStyle = {
  font: { bold: true, color: { argb: "FF1E1E1E" } },
  alignment: { vertical: "middle" as const, horizontal: "left" as const },
  fill: { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFEFF4F8" } },
  border: {
    top: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    left: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    bottom: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    right: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
  },
};

const cellBorder = {
  top: { style: "thin" as const, color: { argb: "FFE2E8F0" } },
  left: { style: "thin" as const, color: { argb: "FFE2E8F0" } },
  bottom: { style: "thin" as const, color: { argb: "FFE2E8F0" } },
  right: { style: "thin" as const, color: { argb: "FFE2E8F0" } },
};

export const buildExcel = async (
  rows: ProductExportRow[],
  products: PricewiseProduct[],
): Promise<Buffer> => {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet("PriceWise Results");

  worksheet.columns = HEADERS.map((header) => ({
    header: header.header,
    key: header.key,
    width: 20,
  }));

  worksheet.getRow(1).eachCell((cell) => {
    cell.style = headerStyle;
  });

  const bestPriceIds = new Set(
    products
      .filter((product) => product.bestPrice)
      .map((product) => product.id),
  );

  rows.forEach((row) => {
    const newRow = worksheet.addRow(row);
    newRow.eachCell((cell) => {
      cell.border = cellBorder;
    });
    if (bestPriceIds.has(row.id) && row.precio !== null) {
      const priceCell = newRow.getCell("precio");
      priceCell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFDEF6E5" },
      };
      priceCell.font = { bold: true, color: { argb: "FF1F7A4D" } };
    }
  });

  worksheet.columns.forEach((column) => {
    if (!column) return;
    let max = (column.header as string | undefined)?.length ?? 12;
    column.eachCell?.({ includeEmpty: true }, (cell) => {
      const value = cell.value;
      if (value === null || typeof value === "undefined") return;
      const length =
        typeof value === "number"
          ? value.toString().length
          : String(value).length;
      if (length > max) {
        max = length;
      }
    });
    column.width = Math.min(Math.max(max + 2, 12), 60);
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
};
