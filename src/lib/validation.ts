import { z } from "zod";
import { TRUCK_TONNES, type LoadItem } from "./catalog";

const text = z.string().trim().min(1, "Bitte ausfüllen.").max(160);
const mixedItemsSchema = z.array(z.object({
  product: z.enum(["bigbag", "bags"]),
  tonnes: z.number().int().min(TRUCK_TONNES).refine(value => Number.isSafeInteger(value) && value % TRUCK_TONNES === 0, "Je Gebindeart sind volle 24-Tonnen-Ladungen erforderlich."),
})).length(2).refine(items => new Set(items.map(item => item.product)).size === 2, "Bitte jede Gebindeart genau einmal angeben.");
function validateLoads(items: LoadItem[] | undefined, total: number, addresses: number, context: z.RefinementCtx) {
  if (items && (addresses !== 1 || items.reduce((sum, item) => sum + item.tonnes, 0) !== total)) {
    context.addIssue({ code: "custom", message: "Die Gebindemengen müssen der Gesamtmenge entsprechen. Unterschiedliche Gebindearten sind nur bei einer Lieferadresse möglich.", path: ["items"] });
  }
  if (addresses > 1 && total !== TRUCK_TONNES) {
    context.addIssue({ code: "custom", message: "Eine Gemeinschaftsbestellung teilt genau eine 24-Tonnen-Ladung einer Gebindeart. Bitte die Teilmengen entsprechend angeben." });
  }
}
export const postcodeSchema = z.string().regex(/^\d{5}$/, "Bitte eine deutsche, fünfstellige Postleitzahl angeben.");
export const addressSchema = z.object({
  street: text,
  postcode: postcodeSchema,
  city: text,
});
export const postcodePriceInputSchema = z.object({
  product: z.enum(["bigbag", "bags"]),
  postcode: postcodeSchema,
  tonnes: z.number().int().min(TRUCK_TONNES).refine(value => Number.isSafeInteger(value) && value % TRUCK_TONNES === 0, "Die Menge muss 24, 48, 72 … Tonnen ergeben."),
  items: mixedItemsSchema.optional(),
}).superRefine((input, context) => validateLoads(input.items, input.tonnes, 1, context));
export type PostcodePriceInput = z.infer<typeof postcodePriceInputSchema>;
export const participantSchema = z.object({
  company: text,
  contact: text,
  email: z.email("Bitte eine gültige E-Mail-Adresse angeben.").max(254),
  phone: z.string().trim().min(5).max(40),
  vatId: z.string().trim().max(30),
  tonnes: z.number().int().min(1),
  address: addressSchema,
  billingAddress: addressSchema,
});
export const quoteInputSchema = z.object({
  product: z.enum(["bigbag", "bags"]),
  items: mixedItemsSchema.optional(),
  deliveries: z.array(z.object({ tonnes: z.number().int().min(1), address: addressSchema })).min(1).max(3),
}).superRefine((input, context) => {
  const total = input.deliveries.reduce((sum, delivery) => sum + delivery.tonnes, 0);
  if (!Number.isSafeInteger(total) || total % TRUCK_TONNES !== 0) {
    context.addIssue({ code: "custom", message: "Die Gesamtmenge muss volle 24-Tonnen-Ladungen ergeben: 24, 48, 72 … Tonnen.", path: ["deliveries"] });
  }
  validateLoads(input.items, total, input.deliveries.length, context);
});
export const quoteRequestSchema = quoteInputSchema.and(z.object({
  postcodePriceToken: z.string().min(10).max(4000).optional(),
}));
export const orderInputSchema = z.object({
  quoteToken: z.string().min(10).max(12000),
  requestId: z.uuid(),
  legalVersion: z.string().regex(/^[a-f0-9]{64}$/, "Die Fassung der Vertragsbedingungen ist ungültig. Bitte laden Sie das Bestellformular neu."),
  product: z.enum(["bigbag", "bags"]),
  items: mixedItemsSchema.optional(),
  participants: z.array(participantSchema).min(1).max(3),
  businessAccepted: z.literal(true, { error: "Bestellungen sind ausschließlich für Gewerbetreibende und öffentliche Auftraggeber. Kein Verkauf an Privatkunden." }),
  termsAccepted: z.literal(true, { error: "Bitte die AGB bestätigen." }),
}).superRefine((input, context) => validateLoads(input.items, input.participants.reduce((sum, participant) => sum + participant.tonnes, 0), input.participants.length, context));
export type QuoteInput = z.infer<typeof quoteInputSchema>;
export type Participant = z.infer<typeof participantSchema>;
export type OrderInput = z.infer<typeof orderInputSchema>;
export function quoteInputFromOrder(order: OrderInput): QuoteInput {
  return quoteInputSchema.parse({
    product: order.product,
    ...(order.items ? { items: order.items } : {}),
    deliveries: order.participants.map(({ tonnes, address }) => ({ tonnes, address })),
  });
}
