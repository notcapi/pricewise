declare module "csv-stringify/browser/esm" {
  export function stringify(
    records: Array<Record<string, unknown> | unknown[]>,
    options?: { header?: boolean },
  ): string;
}
