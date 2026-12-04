export const ORDER_RECEIPT_SUBJECT_PREFIX = "Eingangsbestätigung Ihrer Bestellung ";
export const ORDER_RECEIPT_LOGO_CID = "streusalz-logo@streusalz-grosshandel.de";

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function orderReceiptHtml(subject: string, body: string) {
  const paragraphs = body.split(/\n{2,}/).map(paragraph => {
    const [first, ...lines] = paragraph.split("\n");
    const content = lines.length && first.endsWith(":")
      ? `<strong style="color:#10243e;">${escapeHtml(first)}</strong><br>${lines.map(escapeHtml).join("<br>")}`
      : escapeHtml(paragraph).replace(/\n/g, "<br>");
    return `<p style="margin:0 0 20px;font-size:15px;line-height:1.75;color:#334155;">${content}</p>`;
  }).join("\n");
  return `<!doctype html>
<html lang="de">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background-color:#edf1f5;font-family:Arial,Helvetica,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">Ihre Bestellung ist eingegangen. Wir melden uns unverzüglich bei Ihnen. Dies ist noch keine Auftragsannahme.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#edf1f5;">
    <tr><td align="center" style="padding:28px 12px;">
      <!--[if mso]><table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;background-color:#ffffff;border:1px solid #dce3eb;">
        <tr><td style="padding:28px 28px 24px;border-bottom:4px solid #e8bb67;">
          <img src="cid:${ORDER_RECEIPT_LOGO_CID}" width="96" height="49" alt="Streusalz Großhandel" style="display:block;border:0;width:96px;height:49px;">
          <p style="margin:14px 0 4px;font-size:20px;line-height:1.3;font-weight:bold;color:#10243e;">STREUSALZ-<br>GROSSHANDEL.DE</p>
          <p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;">BigBags · 25-kg-Sackware · Lieferung auf Rechnung</p>
        </td></tr>
        <tr><td style="padding:28px;background-color:#10243e;">
          <p style="margin:0 0 12px;font-size:11px;line-height:1.5;letter-spacing:2px;font-weight:bold;color:#e8bb67;">EINGANGSBESTÄTIGUNG</p>
          <h1 style="margin:0 0 16px;font-size:28px;line-height:1.25;color:#ffffff;">Ihre Bestellung ist eingegangen.</h1>
          <p style="margin:0;font-size:16px;line-height:1.6;color:#e3eaf2;">Wir melden uns unverzüglich bei Ihnen.</p>
        </td></tr>
        <tr><td style="padding:24px 28px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:16px 18px;background-color:#fff7e9;border-left:4px solid #e8bb67;font-size:13px;line-height:1.7;color:#66502c;">
            <strong>Wichtig: ausschließlich Eingangsbestätigung.</strong><br>
            Diese E-Mail ist keine Auftragsbestätigung, keine Auftragsannahme und keine verbindliche Lieferzusage.
          </td></tr></table>
        </td></tr>
        <tr><td style="padding:28px 28px 8px;overflow-wrap:anywhere;">${paragraphs}</td></tr>
        <tr><td style="padding:20px 28px;border-top:1px solid #dce3eb;background-color:#f8fafc;">
          <p style="margin:0;font-size:12px;line-height:1.7;color:#64748b;">Automatische Eingangsbestätigung von Streusalz Großhandel.<br>Ein Vertrag kommt erst durch unsere ausdrückliche Auftragsannahme zustande.</p>
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>`;
}
