import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { csrfOrigin, limitKey, rateLimit } from "./auth";
import { money, PRODUCTS } from "./catalog";
import { requireCheckout, seller, signingSecret } from "./config";
import { database, type Database } from "./db";
import { AppError } from "./errors";
import { errorResponse, readJson } from "./http";
import { requireCron, smtpTransport } from "./mail";
import { readSignedPrice, readSignedQuote } from "./pricing";
import { composeOffer, offerNumber, type Offer } from "./offer-document";

const input = z.object({
  email: z.string().trim().pipe(z.email("Bitte prüfen Sie Ihre E-Mail-Adresse.").max(254)),
  kind: z.enum(["postcode", "quote"]),
  token: z.string().min(10).max(16000),
  availability: z.union([z.literal(true), z.iso.date("Bitte prüfen Sie den Wunschtermin.")]).optional(),
}).strict();
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Berlin", weekday: "short", hour: "2-digit", hourCycle: "h23",
});
export function isOfferWindow(date: Date) {
  const parts = clock.formatToParts(date);
  const hour = Number(parts.find(part => part.type === "hour")?.value);
  return parts.some(part => part.type === "weekday" && part.value !== "Sun") && hour >= 7 && hour < 17;
}
function phoneNumber() {
  const phone = process.env.OFFER_CONTACT_PHONE?.replace(/\s/g, "");
  if (!phone || !/^\+[1-9]\d{6,14}$/.test(phone)) throw new AppError("Der Angebotsversand ist derzeit nicht verfügbar.", 503);
  return phone;
}
function digest(key: string) {
  return createHmac("sha256", signingSecret()).update(key).digest("hex");
}

// Allowlist the public amounts and delivery areas. Never queue street or customer details.
export function offerDetails(kind: "postcode" | "quote", token: string): Offer {
  const price = kind === "postcode" ? readSignedPrice(token) : readSignedQuote(token);
  const { netCents, vatCents, grossCents } = price;
  const stops = "lines" in price
    ? price.input.deliveries.map(({ address, tonnes }, i) => ({ postcode: address.postcode, tonnes, netCents: price.lines[i].netCents }))
    : [{ postcode: price.input.postcode, tonnes: price.input.tonnes, netCents }];
  const tonnes = stops.reduce((sum, stop) => sum + stop.tonnes, 0);
  const items = price.items ?? [{ product: price.input.product, tonnes, netCents }];
  return { tonnes, stops, items, netCents, vatCents, grossCents };
}

const ready = new WeakMap<Database, Promise<void>>();
export function prepareOffers(db: Database) {
  const existing = ready.get(db);
  if (existing) return existing;
  const setup = db.transaction(async tx => {
    await tx.query("SELECT pg_advisory_xact_lock(71072254)");
    await tx.query(`CREATE TABLE IF NOT EXISTS shop_offers (
      id uuid NOT NULL, internal boolean NOT NULL DEFAULT false, dedupe text UNIQUE, email text NOT NULL, snapshot jsonb NOT NULL,
      requested_at timestamptz NOT NULL DEFAULT now(),
      send_after timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
      attempts integer NOT NULL DEFAULT 0, PRIMARY KEY (id, internal)
    )`);
  }).catch(err => { ready.delete(db); throw err; });
  ready.set(db, setup);
  return setup;
}

export async function enqueueOffer(db: Database, email: string, snapshot: Offer) {
  await prepareOffers(db);
  const dedupe = digest(JSON.stringify([email.toLowerCase(), snapshot]));
  const rows = await db.query<{ id: string }>(`WITH received AS (
    INSERT INTO shop_offers (id,dedupe,email,snapshot)
    VALUES ($1,$2,$3,$4::jsonb) ON CONFLICT (dedupe) DO UPDATE
    SET attempts=0, requested_at=now(), send_after=now()+interval '15 minutes', id=excluded.id
    WHERE shop_offers.attempts>=5 AND shop_offers.send_after<=now()
    RETURNING id, email, snapshot
  ) INSERT INTO shop_offers(id,internal,email,snapshot,send_after)
    SELECT id,true,email,snapshot,now() FROM received RETURNING id`,
    [randomUUID(), dedupe, email, JSON.stringify(snapshot)]);
  return rows[0]?.id;
}

function failure(error: unknown) {
  if (error instanceof AppError || error instanceof z.ZodError) return errorResponse(error);
  console.error("Offer service unavailable");
  return NextResponse.json({ error: "Bitte versuchen Sie es später erneut oder schreiben Sie uns eine E-Mail." }, { status: 503 });
}
export async function requestOffer(request: Request) {
  try {
    csrfOrigin(request);
    requireCheckout();
    phoneNumber();
    if ((process.env.CRON_SECRET?.length ?? 0) < 32) throw new AppError("Versand derzeit nicht verfügbar.", 503);
    await rateLimit(request, "offer", 6);
    const { email, token, kind, availability } = await readJson(request, input);
    const snapshot = offerDetails(kind, token);
    if (availability) snapshot.availability = availability;
    await limitKey("offer-email:" + digest(email.toLowerCase()), 3, 3600);
    const db = await database();
    const id = await enqueueOffer(db, email, snapshot);
    if (id) after(async () => { await sendNotices(db, id); });
    return NextResponse.json({ queued: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch (err) { return failure(err); }
}

type Row = { id: string; email: string; snapshot: Offer; requested_at: Date | string; attempts: number };
function notice(row: Row) {
  const to = z.email().parse(process.env.ORDER_NOTIFICATION_COPY_EMAIL?.trim());
  const price = row.snapshot;
  const number = offerNumber(row.id, new Date(row.requested_at));
  const areas = price.stops.map(s => s.postcode).join(" / ");
  return {
    from: process.env.MAIL_FROM || seller().email, to, replyTo: row.email,
    subject: `Neue Anfrage · ${price.tonnes} t · PLZ ${areas} · ${number}`,
    messageId: `<anfrage-${row.id}@streusalz-grosshandel.de>`,
    text: [
      "Unverbindliche Angebotsanfrage · " + number,
      "Kontakt   " + row.email,
      ...(price.availability ? [
        "Bitte Verfügbarkeit und Liefertermin prüfen und dem Kunden separat antworten.",
        ...(typeof price.availability === "string" ? ["Wunschtermin   " + price.availability.split("-").reverse().join(".")] : []),
      ] : []),
      ...price.stops.map(s => `Liefer-PLZ ${s.postcode} · ${s.tonnes} t`),
      "",
      ...price.items.map(i => `${i.tonnes} t ${PRODUCTS[i.product].shortName} · ${money(Math.round(i.netCents / i.tonnes))} netto je t`),
      "Gesamt netto inkl. Lieferung   " + money(price.netCents),
      "19 % MwSt.   " + money(price.vatCents),
      "Gesamt brutto inkl. Lieferung   " + money(price.grossCents),
      "", "Das PDF-Angebot wird automatisch separat versendet. Es liegt noch keine Bestellung vor.",
    ].join("\n"),
  };
}

export function sendNotices(db: Database, id?: string) {
  return drainOffers(db, true, () => new Date(), id);
}
export function sendDueOffers(db: Database, now = () => new Date()) {
  return drainOffers(db, false, now);
}
async function drainOffers(db: Database, internal: boolean, now: () => Date, id?: string) {
  let sent = 0, failed = 0;
  const allowed = () => internal || isOfferWindow(now());
  if (!allowed()) return { sent, failed };
  const deadline = Date.now() + 30000;
  await prepareOffers(db);
  if (!internal) await db.query("DELETE FROM shop_offers WHERE requested_at <= now() - interval '7 days'");
  for (let i = 0; i < 10 && Date.now() < deadline && allowed(); i++) {
    // Lease the row in a single statement. Another cron run cannot send the same request in parallel.
    const [row] = await db.query<Row>(`WITH due AS (
      SELECT id FROM shop_offers WHERE internal=$1 AND ($2::uuid IS NULL OR id=$2) AND send_after <= now() AND attempts < 5
      ORDER BY send_after,requested_at LIMIT 1 FOR UPDATE SKIP LOCKED
    ) UPDATE shop_offers SET send_after = now() + interval '10 minutes', attempts = attempts + 1
      WHERE internal=$1 AND id IN (SELECT id FROM due) RETURNING *`, [internal, id ?? null]);
    if (!row) break;
    try {
      const message = internal ? notice(row) : { ...await composeOffer(row.id, new Date(row.requested_at), row.snapshot, phoneNumber()), to: row.email };
      if (!allowed() || Date.now() >= deadline) {
        await db.query("UPDATE shop_offers SET send_after=now(), attempts=attempts-1 WHERE id=$1 AND internal=$2", [row.id, internal]);
        break;
      }
      const result = await smtpTransport().sendMail(message);
      if (!result.accepted?.length || result.rejected?.length) throw new Error("SMTP rejected");
      console.info(internal ? "Offer notice accepted by SMTP" : "Offer PDF accepted by SMTP");
    } catch {
      console.error(internal ? "Offer notice failed" : "Offer delivery failed", row.id, row.attempts);
      failed++;
      break;
    }
    await db.query("DELETE FROM shop_offers WHERE id=$1 AND internal=$2", [row.id, internal]);
    sent++;
  }
  return { sent, failed };
}

export async function dispatchOffers(request: Request) {
  try {
    requireCron(request);
    requireCheckout();
    const db = await database();
    await prepareOffers(db);
    const [offers, notices] = await Promise.all([sendDueOffers(db), sendNotices(db)]);
    return NextResponse.json({ ...offers, notices }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) { return failure(err); }
}
