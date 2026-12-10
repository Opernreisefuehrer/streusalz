"use client";
import { useRef, useState, type ReactNode } from "react";

type Props = {
  expanded?: boolean;
  offer: { kind: "postcode" | "quote"; token: string } | null;
  enabled: boolean;
  pricing?: boolean;
  validTotal?: boolean;
  postcodeField?: ReactNode;
  priceError?: ReactNode;
  retry?: () => void;
  children?: ReactNode;
};

export function OfferRequest({ expanded = false, offer, enabled, pricing, validTotal = true,
  postcodeField, priceError, retry, children }: Props) {
  const [open, setOpen] = useState(expanded);
  const [sending, setSending] = useState(false);
  const [receipt, setReceipt] = useState<{ email: string; delivery: boolean }>();
  const [delivery, setDelivery] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  function focusPanel() {
    requestAnimationFrame(() => {
      panel.current?.focus({ preventScroll: true });
      panel.current?.scrollIntoView({ block: "center" });
    });
  }
  function show(withDelivery = false) {
    setOpen(true);
    if (withDelivery) setDelivery(true);
    if (receipt) return focusPanel();
    requestAnimationFrame(() => {
      field.current?.focus({ preventScroll: true });
      field.current?.scrollIntoView({ block: "center" });
    });
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || !enabled || receipt || pricing) return;
    if (!validTotal) return setError("Bitte wählen Sie mindestens eine ganze Lkw-Ladung aus.");
    if (!offer) return setError("Bitte prüfen Sie Ihre Liefer-PLZ und warten Sie auf den Lieferpreis.");
    const email = field.current?.value.trim();
    if (!email) return setError("Bitte geben Sie Ihre E-Mail-Adresse ein.");
    const date = new FormData(event.currentTarget).get("wish");
    lock.current = true;
    setSending(true);
    setError("");
    try {
      const result = await fetch("/api/angebot", {
        method: "POST", headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(35000),
        body: JSON.stringify({ ...offer, email, ...(delivery ? { availability: date || true } : {}) }),
      });
      const data = await result.json();
      if (!result.ok || data.queued !== true) {
        setError(data.error || "Die Anfrage konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.");
        return;
      }
      setReceipt({ email, delivery });
      focusPanel();
    } catch {
      setError("Der Eingang konnte nicht bestätigt werden. Bitte versuchen Sie es erneut.");
    } finally {
      lock.current = false;
      setSending(false);
    }
  }

  return <div className="offer-request">
    {!expanded && <button className="button offer-toggle full-width" type="button" id="offer-toggle"
      aria-expanded={open} aria-controls="offer-panel" onClick={() => show()}>
      {receipt ? "Anfrage erhalten ✓" : "Unverbindliches Angebot per E-Mail"}
    </button>}
    <div id="offer-panel" ref={panel} hidden={!open} tabIndex={-1}>
      {!open ? null : receipt ? <div className="message message-success offer-receipt" role="status">
        <h2>Vielen Dank für Ihre Anfrage!</h2>
        <p>Ihr persönliches Angebot senden wir an <b>{receipt.email}</b>.</p>
        {receipt.delivery && <p>Wir prüfen die Verfügbarkeit und stimmen den Liefertermin gesondert mit Ihnen ab.</p>}
        <p>Ihre Anfrage ist unverbindlich.</p>
        <button type="button" className="text-link" onClick={() => { setReceipt(undefined); setDelivery(false); }}>Weitere Anfrage stellen</button>
      </div> : <form onSubmit={submit} aria-label="Unverbindliches Angebot anfordern" onChange={() => setError("")}>
        <fieldset disabled={sending} className="offer-fields">
          {children}
          <div className={expanded ? "inquiry-contact" : undefined}>
            {postcodeField}
            <label className="field">Ihre E-Mail für das Angebot
              <input ref={field} name="email" type="email" required autoComplete="email" maxLength={254} placeholder="name@firma.de" />
            </label>
          </div>
          <label className="offer-delivery"><input type="checkbox" checked={delivery} onChange={e => setDelivery(e.target.checked)} />
            Verfügbarkeit und Liefertermin anfragen
          </label>
          {delivery && <label className="field">Wunschtermin (optional)
            <input type="date" name="wish" min={new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date())} />
            <span className="field-help">Gerne klären wir für Sie, ob eine Lieferung zu diesem Termin möglich ist.</span>
          </label>}
          {!validTotal && <div role="alert" className="message message-error">Bitte wählen Sie mindestens eine ganze Lkw-Ladung aus.</div>}
          {priceError}
          {error && <div role="alert" className="message message-error">{error}</div>}
          {priceError && retry ? <button type="button" className="button full-width" onClick={retry}>Preis erneut berechnen</button> :
            <button type="submit" className="button full-width" aria-live="polite" disabled={!enabled || sending || pricing || !validTotal}>
              {sending ? "Anfrage wird übermittelt …" : pricing ? "Preis wird berechnet …" : "Anfrage senden"}
            </button>}
          {!enabled && <p>Der Versand ist in dieser Vorschau deaktiviert.</p>}
          <p>Wir bearbeiten Anfragen montags bis samstags von 7 bis 17 Uhr. Ihr Angebot erhalten Sie als PDF per E-Mail.</p>
          <p>Keine Bestellung. Kein Newsletter. <a href="/datenschutz" target="_blank" rel="noopener noreferrer">Datenschutz</a></p>
        </fieldset>
      </form>}
    </div>
    {!open && <button type="button" className="offer-contact" onClick={() => show(true)}>Verfügbarkeit und Liefertermin anfragen</button>}
  </div>;
}
