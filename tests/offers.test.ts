import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { PDFDocument } from "pdf-lib";
import { embeddedDatabase } from "../src/lib/db";
import { signToken } from "../src/lib/tokens";
import { dispatchOffers, enqueueOffer, isOfferWindow, offerDetails, sendDueOffers, sendNotices } from "../src/lib/offers";
import { composeOffer, orderLink, type Offer } from "../src/lib/offer-document";

const sendMail = vi.hoisted(() => vi.fn());
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }));
const phone = "+491234567890";
const choice: Offer = {
  tonnes: 24, netCents: 439823, vatCents: 83566, grossCents: 523389,
  items: [{ product: "bigbag", tonnes: 24, netCents: 439823 }],
  stops: [{ postcode: "08451", tonnes: 24, netCents: 439823 }],
};
const open = () => new Date("2026-12-12T06:00:00Z");
beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "test-only-secret-with-more-than-32-characters");
  vi.stubEnv("SITE_URL", "https://www.streusalz-grosshandel.de");
  vi.stubEnv("OFFER_CONTACT_PHONE", phone);
  vi.stubEnv("ORDER_NOTIFICATION_COPY_EMAIL", "internal@example.invalid");
  vi.stubEnv("SMTP_HOST", "smtp.example.invalid");
  vi.stubEnv("SMTP_USER", "dummy");
  vi.stubEnv("SMTP_PASSWORD", "dummy");
  sendMail.mockReset();
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("offer requests", () => {
  it.each([
    ["2026-12-12T05:59Z", false], ["2026-12-12T06:00Z", true],
    ["2026-12-12T15:59Z", true], ["2026-12-12T16:00Z", false],
    ["2026-12-13T10:00Z", false], ["2027-03-29T05:00Z", true],
    ["2027-06-02T14:59Z", true], ["2027-06-02T15:00Z", false],
    ["2027-11-01T05:59Z", false],
  ] as const)("filters %s in Europe/Berlin", (iso, expected) => {
    expect(isOfferWindow(new Date(iso))).toBe(expected);
  });
  it("uses signed public amounts only and blocks unauthenticated dispatch", async () => {
    const token = signToken("postcode-price", {
      createdOn: "2026-12-10", input: { tonnes: 24, product: "bigbag", postcode: "08451" },
      netCents: 439823, vatCents: 83566, grossCents: 523389, privateData: "unknown",
    }, 60);
    expect(offerDetails("postcode", token)).toEqual(choice);
    expect(() => offerDetails("quote", token)).toThrow();
    expect(() => offerDetails("postcode", "x" + token)).toThrow();
    const reply = await dispatchOffers(new Request("https://www.streusalz-grosshandel.de/api/angebot"));
    expect(reply.status).toBe(401);
  });
  it("creates a one-page PDF, a telephone link and a checkout URL without an address or price", async () => {
    const msg = await composeOffer("01234567", open(), choice, phone);
    expect(msg.html).toContain("tel:" + phone);
    expect(msg.text).toContain("solange der Vorrat reicht");
    expect(msg.text).toContain("4.398,23");
    for (const body of [msg.text, msg.html]) {
      expect(body).toContain("24 Tonnen Streusalz in BigBags");
      expect(body).not.toMatch(/automatisch|15.?20 Minuten|Versandtag|gesondert mit Ihnen/i);
    }
    expect(msg.html).not.toMatch(/Manowo|Einkaufspreis|30 Minuten|Tageswechsel|gültig bis/i);
    expect(orderLink(choice)).toBe("https://www.streusalz-grosshandel.de/bestellen?plz=08451&bigbags=1");
    const pdf = await PDFDocument.load(msg.attachments[0].content);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getPage(0).node.Annots()?.size()).toBe(3);
    expect(sendMail).not.toHaveBeenCalled();
  });
  it("acknowledges the requested day without confirming delivery", async () => {
    const msg = await composeOffer("12345678", open(), {
      ...choice, items: [{ ...choice.items[0], product: "bags" }], availability: "2027-01-20",
    }, phone);
    for (const body of [msg.html, msg.text]) {
      expect(body).toContain("24 Tonnen Streusalz in 25-kg-Säcken");
      expect(body).toContain("Ob wir am 20.01.2027 liefern können, klären wir gesondert mit Ihnen.");
    }
  });
  it("forwards an optional delivery date to the seller without sending the customer offer early", async () => {
    const client = new PGlite();
    const db = embeddedDatabase(client);
    try {
      const id = await enqueueOffer(db, "contact@example.invalid", { ...choice, availability: "2027-01-20" });
      sendMail.mockResolvedValueOnce({ accepted: ["internal@example.invalid"], rejected: [] });
      expect((await sendNotices(db, id)).sent).toBe(1);
      expect(sendMail.mock.calls[0][0].text).toContain("20.01.2027");
      expect(sendMail.mock.calls[0][0].to).toBe("internal@example.invalid");
      expect((await sendDueOffers(db, open)).sent).toBe(0);
    } finally { await client.close(); }
  });
  it("queues once, waits at least fifteen minutes, retries failures and removes successful requests", async () => {
    const client = new PGlite();
    const db = embeddedDatabase(client);
    try {
      const id = await enqueueOffer(db, "test@example.invalid", choice);
      expect(id).toBeTruthy();
      expect(await enqueueOffer(db, "TEST@example.invalid", choice)).toBeUndefined();
      sendMail.mockResolvedValueOnce({ accepted: ["internal@example.invalid"], rejected: [] });
      expect((await sendNotices(db, id)).sent).toBe(1);
      expect((await sendNotices(db)).sent).toBe(0);
      expect(sendMail).toHaveBeenCalledTimes(1);
      expect(sendMail.mock.calls[0][0]).toMatchObject({ to: "internal@example.invalid", replyTo: "test@example.invalid" });
      expect(sendMail.mock.calls[0][0].subject).toContain("Neue Anfrage");
      expect(sendMail.mock.calls[0][0].text).toContain("4.398,23");
      sendMail.mockClear();
      const jobs = await db.query("SELECT id FROM shop_offers WHERE send_after >= requested_at + interval '15 minutes'");
      expect(jobs).toHaveLength(1);
      expect((await sendDueOffers(db, open)).sent).toBe(0);
      await db.query("UPDATE shop_offers SET send_after=now()-interval '1 second'");
      await sendDueOffers(db, () => new Date("2026-12-13T12:00Z"));
      expect(sendMail).not.toHaveBeenCalled();
      sendMail.mockRejectedValueOnce(new Error("temporary"));
      expect((await sendDueOffers(db, open)).failed).toBe(1);
      expect((await sendDueOffers(db, open)).sent).toBe(0);
      await db.query("UPDATE shop_offers SET send_after=now()-interval '1 second'");
      sendMail.mockResolvedValueOnce({ accepted: ["test@example.invalid"], rejected: [] });
      expect((await sendDueOffers(db, open)).sent).toBe(1);
      expect(sendMail).toHaveBeenCalledTimes(2);
      expect(sendMail.mock.calls[1][0].to).toBe("test@example.invalid");
      expect(JSON.stringify(sendMail.mock.calls[1][0].html)).not.toContain("internal@example.invalid");
      expect(await db.query("SELECT id FROM shop_offers")).toHaveLength(0);
    } finally { await client.close(); }
  }, 45000);
});
