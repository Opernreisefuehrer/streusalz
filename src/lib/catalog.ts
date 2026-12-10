export const PRODUCTS = {
  bigbag: { name: "Streusalz im BigBag", shortName: "BigBags", unit: "1 BigBag = 1 Tonne" },
  bags: { name: "Streusalz in 25-kg-Säcken", shortName: "25-kg-Sackware", unit: "40 Säcke = 1 Palette = 1 Tonne" },
} as const;

export type Product = keyof typeof PRODUCTS;
export interface LoadItem { product: Product; tonnes: number }
export function productLabel(product: Product, items?: LoadItem[]) {
  return items ? items.map(item => PRODUCTS[item.product].shortName).join(" + ") : PRODUCTS[product].shortName;
}
export function productContents(product: Product, tonnes: number, items?: LoadItem[]) {
  return (items ?? [{ product, tonnes }]).map(item => `${item.tonnes} Tonnen ${PRODUCTS[item.product].name}`).join("\n");
}
export const TRUCK_TONNES = 24;
export const DELIVERY_RANGE = "5 Tage bis 3 Wochen";
export const DELIVERY_TIME = `${DELIVERY_RANGE}, je nach Vereinbarung`;
export const VAT_PERCENT = 19;
export function money(cents: number) {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(cents / 100);
}
export function displayDate(value: string) {
  return new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin" }).format(new Date(`${value.slice(0, 10)}T12:00:00Z`));
}
export function deliveryEstimate(line: { deliveryDate?: string; deliveryTime?: string }) {
  return line.deliveryDate ? displayDate(line.deliveryDate) : line.deliveryTime ?? DELIVERY_TIME;
}
