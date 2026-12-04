import { describe, expect, it } from "vitest";
import nodemailer from "nodemailer";
import { join } from "node:path";
import { orderReceiptHtml, ORDER_RECEIPT_LOGO_CID, ORDER_RECEIPT_SUBJECT_PREFIX } from "../src/lib/order-receipt-email";

describe("branded order-received email", () => {
  it("preserves customer text while escaping HTML and keeping receipt-only wording", () => {
    const html = orderReceiptHtml(`${ORDER_RECEIPT_SUBJECT_PREFIX}B-2026-123456`, 'Guten Tag <Muster & Partner>,\n\nIhre Angaben:\n<img src="https://example.invalid/tracking.png">\n\nWir melden uns unverzüglich bei Ihnen.');
    expect(html).toContain("Guten Tag &lt;Muster &amp; Partner&gt;");
    expect(html).toContain('Ihre Angaben:</strong><br>&lt;img src=&quot;https://example.invalid/tracking.png&quot;&gt;');
    expect(html).not.toContain('<img src="https://');
    expect(html).toContain("keine Auftragsbestätigung, keine Auftragsannahme und keine verbindliche Lieferzusage");
    expect(html).toContain("Ein Vertrag kommt erst durch unsere ausdrückliche Auftragsannahme zustande");
  });
  it("builds a real multipart message with plain text, HTML and an embedded logo without sending SMTP", async () => {
    const subject = `${ORDER_RECEIPT_SUBJECT_PREFIX}B-2026-123456`;
    const text = "Ihre Bestellung ist eingegangen.\n\nWir melden uns unverzüglich bei Ihnen.";
    const transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
    const result = await transport.sendMail({
      from: "shop@example.invalid", to: "customer@example.invalid", subject, text,
      html: orderReceiptHtml(subject, text),
      attachments: [{
        filename: "streusalz-logo.png", path: join(process.cwd(), "public", "images", "streusalz-logo.png"),
        cid: ORDER_RECEIPT_LOGO_CID, contentType: "image/png", contentDisposition: "inline",
      }],
    });
    const mime = result.message.toString();
    expect(mime).toContain("multipart/alternative");
    expect(mime).toContain("multipart/related");
    expect(mime).toContain("Content-Type: text/plain");
    expect(mime).toContain("Content-Type: text/html");
    expect(mime).toContain("Content-Type: image/png");
    expect(mime).toContain(`Content-ID: <${ORDER_RECEIPT_LOGO_CID}>`);
    expect(mime).toContain("Content-Disposition: inline;");
  });
});
