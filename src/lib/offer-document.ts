import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFString, rgb } from "pdf-lib";
import { DELIVERY_TIME, money, TRUCK_TONNES, type LoadItem } from "./catalog";
import { siteUrl, seller } from "./config";
import { berlinDate } from "./delivery-date";

export type Offer = {
  availability?: true | string;
  tonnes: number;
  items: (LoadItem & { netCents: number })[];
  stops: { postcode: string; tonnes: number; netCents: number }[];
  netCents: number; vatCents: number; grossCents: number;
};
const stock = "Unser Angebot ist freibleibend und gilt, solange der Vorrat reicht.";
const payment = "Kauf auf Rechnung, zahlbar 14 Tage nach tatsächlicher Lieferung.";
const unloading = "Bitte stellen Sie die Lkw-Zufahrt sicher und organisieren Sie die Entladung vor Ort.";
const logoId = "angebot-logo@streusalz-grosshandel.de";
const escape = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
export function orderLink(offer: Offer) {
  const url = new URL("/bestellen", siteUrl());
  if (offer.stops.length === 1) {
    url.searchParams.set("plz", offer.stops[0].postcode);
    for (const item of offer.items) url.searchParams.set(item.product === "bags" ? "sackware" : "bigbags", String(item.tonnes / TRUCK_TONNES));
  } else {
    url.searchParams.set("gemeinschaft", "1");
    url.searchParams.set("produkt", offer.items[0].product);
  }
  return url.href;
}

let assets: Promise<Buffer[]> | undefined;
export function offerNumber(id: string, requested: Date) {
  return `ANG-${berlinDate(requested).replaceAll("-", "")}-${id.slice(0, 8).toUpperCase()}`;
}
export async function composeOffer(id: string, requested: Date, offer: Offer, phone: string) {
  const business = seller();
  const contact = `${business.name} · ${business.street} · ${business.postcode} ${business.city}`;
  const phoneLabel = phone.replace(/^(\+49)(\d{3})(\d{7,8})$/, "$1 $2 $3");
  const link = orderLink(offer);
  const number = offerNumber(id, requested);
  const date = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "long" }).format(requested);
  const area = offer.stops.map(stop => stop.postcode).join(" / ");
  const multi = offer.stops.length > 1;
  const next = multi
    ? "Bitte ergänzen Sie die Mengen und Adressen der Teilnehmer im Bestellformular."
    : "Ihre Auswahl und die Liefer-PLZ sind im Bestellformular bereits eingetragen.";
  const rows = offer.items.map(item => ({
    title: item.product === "bags" ? "Streusalz in 25-kg-Säcken" : "Streusalz in 1.000-kg-BigBags",
    detail: item.product === "bags" ? `${item.tonnes * 40} Säcke auf ${item.tonnes} Paletten` : `${item.tonnes} BigBags`,
    qty: `${item.tonnes} t`, unit: money(Math.round(item.netCents / item.tonnes)), sum: money(item.netCents),
  }));
  const breakdown = multi ? offer.stops.map(s => `PLZ ${s.postcode} · ${s.tonnes} t · ${money(s.netCents)} netto`) : [];
  const net = money(offer.netCents), tax = money(offer.vatCents), gross = money(offer.grossCents);
  const title = `${offer.tonnes} t Streusalz · Lieferung an PLZ ${area}`;
  const subject = `Ihr Angebot für ${offer.tonnes} t Streusalz inkl. Lieferung · ${number}`;
  assets ??= Promise.all([
    readFile(join(process.cwd(), "public", "images", "streusalz-logo.png")),
    ...["Regular", "Bold"].map(f => readFile(join(process.cwd(), "assets", "fonts", `NotoSans-${f}.ttf`))),
  ]).catch(err => { assets = undefined; throw err; });
  const [logo, regularData, boldData] = await assets;
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setAuthor(business.name);
  pdf.setTitle(subject);
  const regular = await pdf.embedFont(regularData, { subset: true });
  const bold = await pdf.embedFont(boldData, { subset: true });
  const brand = await pdf.embedPng(logo);
  const page = pdf.addPage([595.28, 841.89]);
  const navy = rgb(.085,.18,.295), slate = rgb(.285,.36,.425), gold = rgb(.92,.72,.37);
  const white = rgb(1,1,1), pale = rgb(.94,.97,.96);
  function box(x: number, y: number, width: number, height: number, color = pale) {
    page.drawRectangle({ x, y, width, height, color });
  }
  function line(value: string, x: number, y: number, size = 10, strong = false, color = navy, right = false, max = 507) {
    const font = strong ? bold : regular;
    const actual = Math.min(size, size * max / Math.max(font.widthOfTextAtSize(value, size), 1));
    const width = font.widthOfTextAtSize(value, actual);
    page.drawText(value, { x: right ? x - width : x, y, size: actual, font, color });
  }
  function clickable(url: string, rect: number[]) {
    const ref = pdf.context.register(pdf.context.obj({
      Type: "Annot", Subtype: "Link", Rect: rect, Border: [0, 0, 0],
      A: { Type: "Action", S: "URI", URI: PDFString.of(url) },
    }));
    page.node.addAnnot(ref);
  }
  box(0, 835, 596, 7, gold);
  page.drawImage(brand, { x: 44, y: 758, width: 85, height: 85 * brand.height / brand.width });
  line("STREUSALZ-", 140, 782, 14, true);
  line("GROSSHANDEL.DE", 140, 765, 14, true);
  line(number, 551, 783, 11, true, navy, true, 230);
  line(date, 551, 764, 10, false, slate, true);
  line("Ihr Angebot", 44, 708, 28, true);
  line(title, 44, 681, 14);
  box(44, 630, 507, 29, navy);
  line("Gebinde", 55, 641, 9, true, white);
  line("Menge", 300, 641, 9, true, white, true);
  line("Netto je t", 405, 641, 9, true, white, true);
  line("Netto gesamt", 540, 641, 9, true, white, true);
  rows.forEach((row, i) => {
    const y = 605 - i * 48;
    line(row.title, 55, y, 10, true, navy, false, 182);
    line(row.detail, 55, y - 14, 9, false, slate, false, 182);
    line(row.qty, 300, y, 10, false, navy, true, 60);
    line(row.unit, 405, y, 10, false, navy, true, 98);
    line(row.sum, 540, y, 10, true, navy, true, 125);
  });
  const y = 605 - rows.length * 48;
  box(44, y - 58, 507, 74);
  line("Gesamt netto inkl. Lieferung", 55, y - 7, 13, true);
  line(net, 540, y - 7, 16, true, navy, true, 243);
  line("19 % MwSt.", 55, y - 27, 9, false, slate);
  line(tax, 540, y - 27, 9, false, slate, true);
  line("Gesamt brutto inkl. Lieferung", 55, y - 43, 10);
  line(gross, 540, y - 43, 10, false, navy, true);
  breakdown.forEach((v,i) => line(v, 55, y - 77 - 14*i, 9, false, slate));
  line("Tonnenpreise sind gerundet. Maßgeblich ist der Gesamtpreis.", 44, y - 78 - breakdown.length*14, 8.5, false, slate);
  line("Lieferung und Zahlung", 44, 395, 14, true);
  line(`Voraussichtliche Lieferzeit · ${DELIVERY_TIME}.`, 44, 371, 10, true);
  line(unloading, 44, 351);
  line(payment, 44, 331);
  line(stock, 44, 311);
  line("So bestellen Sie", 44, 265, 14, true);
  line(next, 44, 244);
  line("Prüfen Sie dort den aktuellen Preis und schließen Sie Ihre Bestellung ab.", 44, 225);
  box(44, 163, 174, 40, gold);
  line("Online bestellen", 79, 179, 12, true);
  clickable(link, [44, 163, 218, 203]);
  line("Fragen oder Terminwunsch? Rufen Sie uns an.", 242, 191, 9, false, slate);
  line(phoneLabel, 242, 170, 14, true);
  clickable(`tel:${phone}`, [242, 165, 474, 187]);
  box(44, 118, 507, 1, gold);
  line(contact, 44, 97, 9, true);
  line(business.email, 44, 79, 9);
  clickable(`mailto:${business.email}`, [44, 75, 235, 90]);
  line("www.streusalz-grosshandel.de", 551, 79, 9, true, navy, true);
  line("Für Unternehmen und öffentliche Auftraggeber. Diese Anfrage hat noch keine Bestellung ausgelöst.", 44, 54, 8, false, slate);

  const summary = rows.map(r => `${r.title} · ${r.qty} · ${r.unit} netto je t`);
  const product = offer.items.length === 1 && offer.items[0].product === "bags"
    ? "Streusalz in 25-kg-Säcken" : offer.items.length === 1 ? "Streusalz in BigBags" : "Streusalz";
  const greeting = `vielen Dank für Ihre Anfrage. Im Anhang finden Sie unser Angebot für ${offer.tonnes} Tonnen ${product}. Die Lieferung ist im Preis enthalten.`;
  const deliveryNote = typeof offer.availability === "string"
    ? `Ob wir am ${offer.availability.split("-").reverse().join(".")} liefern können, klären wir gesondert mit Ihnen.`
    : offer.availability ? "Zur Verfügbarkeit und zum möglichen Liefertermin melden wir uns gesondert bei Ihnen." : "";
  const text = `Guten Tag,\n\n${greeting}\n\n${number}\n${title}\n${summary.join("\n")}\n
Gesamt netto inkl. Lieferung    ${net}
19 % MwSt.    ${tax}
Gesamt brutto inkl. Lieferung    ${gross}

Voraussichtliche Lieferzeit · ${DELIVERY_TIME}.
${payment}
${unloading}
${stock}${deliveryNote ? "\n" + deliveryNote : ""}

${next} Prüfen Sie dort bitte den aktuellen Preis.
Online bestellen    ${link}

Haben Sie Fragen? Rufen Sie uns gerne unter ${phoneLabel} an oder antworten Sie auf diese E-Mail.
Bitte nennen Sie uns die Angebotsnummer ${number}.

Freundliche Grüße
${business.name}
Streusalz-Grosshandel.de
${business.street} · ${business.postcode} ${business.city} · ${business.email}`;
  const html = `<!doctype html><html lang="de"><body style="margin:0;background:#f1f4f6">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:16px 8px">
<table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="max-width:590px;background:#fff;border-top:5px solid #eab85e;font:15px/1.55 Arial,sans-serif;color:#152e4b">
<tr><td style="padding:26px 6%">
<img alt="Streusalz-Grosshandel.de" src="cid:${logoId}" width="80"><p style="font-size:12px;color:#50667c;letter-spacing:1px">${number} · ${date}</p>
<h1 style="font-size:25px;margin:12px 0">Ihr Angebot für ${offer.tonnes} t Streusalz</h1>
<p>Guten Tag,</p><p>${escape(greeting)}</p>
<div style="background:#eff7f4;padding:16px;border-radius:6px">
<b>Lieferung an PLZ ${area}</b><br>${summary.map(escape).join("<br>")}
<p style="font-size:19px;font-weight:bold;margin:14px 0 4px">Gesamt netto inkl. Lieferung &nbsp;${net}</p>
<span style="font-size:13px;color:#455e61">19 % MwSt. &nbsp;${tax}<br>Gesamt brutto inkl. Lieferung &nbsp;${gross}</span></div>
<p><b>Voraussichtliche Lieferzeit · ${DELIVERY_TIME}.</b><br>${payment}<br>${unloading}</p>
<p>${stock}</p>${deliveryNote ? `<p>${escape(deliveryNote)}</p>` : ""}<p>${next} Prüfen Sie dort bitte den aktuellen Preis.</p>
<p style="margin:24px 0"><a href="${escape(link)}" style="display:inline-block;background:#eab85e;color:#102540;text-decoration:none;padding:13px 25px;border-radius:5px;font-weight:bold">Online bestellen</a></p>
<p>Haben Sie Fragen? Rufen Sie uns gerne unter <a href="tel:${phone}" style="font-weight:bold;color:#163653">${phoneLabel}</a> an oder antworten Sie auf diese E-Mail. Bitte nennen Sie uns die Angebotsnummer <b>${number}</b>.</p>
<p>Freundliche Grüße<br><b>${escape(business.name)}</b><br>Streusalz-Grosshandel.de</p>
<p style="border-top:1px solid #ddd;padding-top:12px;font-size:12px;color:#526474">${escape(contact)}<br>${escape(business.email)}</p>
</td></tr></table></td></tr></table></body></html>`;
  return {
    from: process.env.MAIL_FROM || business.email, replyTo: business.email,
    messageId: `<angebot-${id}@streusalz-grosshandel.de>`, subject, text, html,
    attachments: [
      { filename: `${number}.pdf`, content: Buffer.from(await pdf.save()), contentType: "application/pdf" },
      { filename: "streusalz-logo.png", content: logo, cid: logoId, contentType: "image/png", contentDisposition: "inline" as const },
    ],
  };
}
