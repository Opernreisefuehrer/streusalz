import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import { DELIVERY_TIME, TRUCK_TONNES, type LoadItem, type Product } from "./catalog";
import { berlinDate, STATES, type State } from "./delivery-date";
import { postcodePriceInputSchema, quoteInputSchema, type PostcodePriceInput, type QuoteInput } from "./validation";
import { dispatchCoordinates, calculatePostcodeDistance, calculateRoute, postcodeState } from "./routing";
import { signToken, verifyToken } from "./tokens";
import { AppError } from "./errors";

const priceCentsPerTonne: Record<Product, number> = { bigbag: 13112, bags: 16707 };

const lineSchema = z.object({
  deliveryIncluded: z.literal(true).optional(),
  tonnes: z.number().int().positive(),
  goodsCents: z.number().int().nonnegative(),
  freightCents: z.number().int().nonnegative(),
  netCents: z.number().int().nonnegative(),
  vatCents: z.number().int().nonnegative(),
  grossCents: z.number().int().nonnegative(),
  deliveryDate: z.string().optional(),
  deliveryTime: z.string().optional(),
  resolvedAddress: z.string(),
  state: z.enum(STATES),
});
const pricedItemsSchema = z.array(z.object({ product: z.enum(["bigbag", "bags"]), tonnes: z.number().int().positive(), netCents: z.number().int().nonnegative() }));
export const quoteSchema = z.object({
  input: quoteInputSchema,
  addressValidation: z.literal("postcode").optional(),
  createdOn: z.string(),
  totalTonnes: z.number().int(),
  trucks: z.number().int(),
  goodsCents: z.number().int(),
  freightCents: z.number().int(),
  netCents: z.number().int(),
  vatCents: z.number().int(),
  grossCents: z.number().int(),
  lines: z.array(lineSchema),
  items: pricedItemsSchema.optional(),
});
export type Quote = z.infer<typeof quoteSchema>;
export const postcodePriceSchema = z.object({
  input: postcodePriceInputSchema,
  createdOn: z.string(),
  netCents: z.number().int().nonnegative(),
  vatCents: z.number().int().nonnegative(),
  grossCents: z.number().int().nonnegative(),
  items: pricedItemsSchema.optional(),
});
export type PostcodePrice = z.infer<typeof postcodePriceSchema>;

const freightCentsPerKm = 200;
const revision = createHash("sha256").update(JSON.stringify({ priceCentsPerTonne, freightCentsPerKm, dispatchCoordinates, tonnes: TRUCK_TONNES, vat: 19 })).digest("hex");
export function readSignedPrice(token: string) {
  return verifyToken(token, "postcode-price", postcodePriceSchema, revision);
}
export function readSignedQuote(token: string) {
  return verifyToken(token, "quote", quoteSchema, revision);
}
function roadFreightCents(metres: number, trucks: number) {
  return Math.round(metres / 1000 * freightCentsPerKm) * trucks;
}
function goodsPrice(product: Product, tonnes: number, items?: LoadItem[]) {
  return (items ?? [{ product, tonnes }]).reduce((sum, item) => sum + item.tonnes * priceCentsPerTonne[item.product], 0);
}
function itemPrices(items: LoadItem[], freightCents: number) {
  const shares = proportionalShares(freightCents, items.map(item => item.tonnes));
  return items.map((item, index) => ({ ...item, netCents: item.tonnes * priceCentsPerTonne[item.product] + shares[index] }));
}
export async function createPostcodePrice(input: PostcodePriceInput) {
  input = postcodePriceInputSchema.parse(input);
  const trucks = input.tonnes / TRUCK_TONNES;
  const freightCents = roadFreightCents(await calculatePostcodeDistance(input.postcode), trucks);
  const goodsCents = goodsPrice(input.product, input.tonnes, input.items);
  const netCents = goodsCents + freightCents;
  const vatCents = Math.round(netCents * 19 / 100);
  const grossCents = netCents + vatCents;
  if (![freightCents, goodsCents, netCents, vatCents, grossCents].every(Number.isSafeInteger)) {
    throw new AppError("Diese Menge überschreitet die technische Grenze der Online-Preisberechnung. Bitte kontaktieren Sie uns.");
  }
  const price: PostcodePrice = { input, createdOn: berlinDate(), netCents, vatCents, grossCents, ...(input.items ? { items: itemPrices(input.items, freightCents) } : {}) };
  return { price, token: signToken("postcode-price", price, { revision }) };
}
export function acceptedPostcodePrice(token: string, input: PostcodePriceInput) {
  const price = readSignedPrice(token);
  if (!isDeepStrictEqual(input, price.input)) {
    throw new AppError("PLZ, Menge oder Gebinde hat sich geändert. Bitte den aktuellen Preis erneut abrufen.");
  }
  return price;
}
export function proportionalShares(totalCents: number, weights: number[]) {
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const divisor = BigInt(totalWeight);
  const parts = weights.map(weight => {
    const numerator = BigInt(totalCents) * BigInt(weight);
    return { share: Number(numerator / divisor), fraction: Number(numerator % divisor) };
  });
  const shares = parts.map(part => part.share);
  let remainder = totalCents - shares.reduce((sum, share) => sum + share, 0);
  const ranked = parts.map((part, index) => ({ index, fraction: part.fraction }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const { index } of ranked) {
    if (remainder-- <= 0) break;
    shares[index]++;
  }
  return shares;
}
export function priceQuote(input: QuoteInput, route: { states: State[]; labels: string[]; metres?: number }, now = new Date(), fixedFreightCents?: number): Quote {
  input = quoteInputSchema.parse(input);
  const totalTonnes = input.deliveries.reduce((sum, delivery) => sum + delivery.tonnes, 0);
  const trucks = totalTonnes / TRUCK_TONNES;
  let freightCents = fixedFreightCents;
  if (freightCents === undefined) {
    if (route.metres === undefined) throw new AppError("Die Preisgrundlage fehlt. Bitte den Gesamtpreis erneut berechnen.", 503);
    freightCents = roadFreightCents(route.metres, trucks);
  }
  if (!Number.isSafeInteger(freightCents) || freightCents < 0 || !Number.isSafeInteger(goodsPrice(input.product, totalTonnes, input.items) + freightCents)) {
    throw new AppError("Diese Menge überschreitet die technische Grenze der Online-Preisberechnung. Bitte kontaktieren Sie uns.");
  }
  const freightShares = proportionalShares(freightCents, input.deliveries.map(delivery => delivery.tonnes));
  const createdOn = berlinDate(now);
  const lines = input.deliveries.map((delivery, index) => {
    const goodsCents = goodsPrice(input.product, delivery.tonnes, input.items);
    const netCents = goodsCents + freightShares[index];
    const vatCents = Math.round(netCents * 19 / 100);
    return {
      deliveryIncluded: true as const, tonnes: delivery.tonnes, goodsCents, freightCents: freightShares[index], netCents, vatCents,
      grossCents: netCents + vatCents,
      deliveryTime: DELIVERY_TIME, resolvedAddress: route.labels[index], state: route.states[index],
    };
  });
  const sum = (key: "goodsCents" | "netCents" | "vatCents" | "grossCents") => lines.reduce((sum, line) => sum + line[key], 0);
  return { input, createdOn, totalTonnes, trucks, freightCents, goodsCents: sum("goodsCents"), netCents: sum("netCents"), vatCents: sum("vatCents"), grossCents: sum("grossCents"), lines, ...(input.items ? { items: itemPrices(input.items, freightCents) } : {}) };
}
export async function createQuote(input: QuoteInput, postcodePriceToken?: string) {
  input = quoteInputSchema.parse(input);
  let price: PostcodePrice | undefined;
  if (input.deliveries.length === 1) {
    const selection = { product: input.product, postcode: input.deliveries[0].address.postcode, tonnes: input.deliveries[0].tonnes, ...(input.items ? { items: input.items } : {}) };
    price = postcodePriceToken ? acceptedPostcodePrice(postcodePriceToken, selection) : (await createPostcodePrice(selection)).price;
  } else if (postcodePriceToken) {
    throw new AppError("Für eine Gemeinschaftsbestellung bitte den Gesamtpreis mit allen Lieferadressen neu berechnen.");
  }
  const address = input.deliveries[0].address;
  const route = price
    ? { states: [postcodeState(address.postcode)], labels: [`${address.street}, ${address.postcode} ${address.city}`] }
    : await calculateRoute(input);
  const fixedFreightCents = price ? price.netCents - goodsPrice(input.product, price.input.tonnes, input.items) : undefined;
  const quote = priceQuote(input, route, new Date(), fixedFreightCents);
  if (price) quote.addressValidation = "postcode";
  if (price?.items) quote.items = price.items;
  return { quote, token: signToken("quote", quote, { revision }) };
}
export function acceptedQuote(token: string, input: QuoteInput) {
  const quote = readSignedQuote(token);
  if (!isDeepStrictEqual(input, quote.input)) {
    throw new AppError("Menge, Gebinde oder Adresse hat sich geändert. Bitte den Gesamtpreis erneut bestätigen.");
  }
  return { ...quote, createdOn: berlinDate() };
}
