"use client";
import { useRef, useState } from "react";

type Props = {
  expanded?: boolean;
  offer: { kind: "postcode" | "quote"; token: string };
  enabled: boolean;
  postcode: string;
  tonnes: number;
  products: string;
};

export function OfferRequest({ expanded = false, offer, enabled, postcode, tonnes, products }: Props) {
  const [open, setOpen] = useState(expanded);
  const [sending, setSending] = useState(false);
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const enquiry = new URLSearchParams({
    subject: `Liefertermin für ${tonnes} t Streusalz – PLZ ${postcode}`,
    body: `Guten Tag,\n\nkönnen Sie ${tonnes} t Streusalz (${products}) nach ${postcode} liefern?\nUnser Wunschtermin ist …\n\nVielen Dank und freundliche Grüße`,
  });
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || !enabled || requested) return;
    lock.current = true;
    setSending(true);
    setError("");
    try {
      const result = await fetch("/api/angebot", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...offer, email: field.current?.value.trim() }),
      });
      const data = await result.json();
      if (!result.ok || data.queued !== true) {
        setError(data.error || "Bitte versuchen Sie es später erneut.");
        return;
      }
      setRequested(true);
    } catch {
      setError("Der Versand konnte nicht bestätigt werden. Bitte versuchen Sie es erneut.");
    } finally {
      lock.current = false;
      setSending(false);
    }
  }
  function show() {
    setOpen(true);
    requestAnimationFrame(() => {
      const target = document.getElementById("offer-panel");
      target?.scrollIntoView({ block: "center" });
      if (requested) target?.focus({ preventScroll: true });
      else field.current?.focus({ preventScroll: true });
    });
  }
  return <div className="offer-request">
    {!expanded && <button className="button offer-toggle full-width" type="button" id="offer-toggle"
      aria-expanded={open} aria-controls="offer-panel" onClick={show}>
      {requested ? "Angebot angefordert ✓" : "Unverbindliches Angebot per E-Mail"}
    </button>}
    <div id="offer-panel" hidden={!open} tabIndex={-1}>
      {!open ? null : requested ? <div role="status" className="message message-success">
        <b>Ihr Angebot ist angefordert.</b> Wir senden Ihnen das PDF in etwa 15–20 Minuten oder im nächsten Versandzeitraum (Mo–Sa, 7–17 Uhr). Sie haben noch nichts bestellt.
      </div> : <form onSubmit={submit} aria-label="Unverbindliches Angebot anfordern">
        <label className="field">Ihre E-Mail für das Angebot
          <input ref={field} type="email" required autoComplete="email" maxLength={254} disabled={sending} placeholder="name@firma.de" />
        </label>
        <button type="submit" className="button full-width" disabled={!enabled || sending}>{sending ? "Anfrage wird übermittelt …" : "PDF-Angebot anfordern"}</button>
        <p>Versand in ca. 15–20 Minuten, Mo–Sa von 7 bis 17 Uhr. Außerhalb dieser Zeiten versenden wir ab 7 Uhr am nächsten Versandtag.</p>
        <p>Keine Bestellung. Kein Newsletter. <a href="/datenschutz" target="_blank" rel="noopener noreferrer">Datenschutz</a></p>
        {!enabled && <p>Der Versand ist in dieser Vorschau deaktiviert.</p>}
        {error && <div role="alert" className="message message-error">{error}</div>}
      </form>}
    </div>
    <a className="offer-contact" href={`mailto:info@streusalz-grosshandel.de?${enquiry.toString().replaceAll("+", "%20")}`}>Verfügbarkeit und Liefertermin anfragen</a>
  </div>;
}
