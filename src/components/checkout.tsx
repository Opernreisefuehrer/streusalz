"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PRODUCTS, TRUCK_TONNES, money, deliveryEstimate, productLabel, type Product, type LoadItem } from "@/lib/catalog";
import { quoteInputSchema, type Participant } from "@/lib/validation";
import type { PostcodePrice, Quote } from "@/lib/pricing";
import { OfferRequest } from "./offer-request";
import { AppError } from "@/lib/errors";

const emptyAddress = () => ({ street: "", postcode: "", city: "" });
const emptyParticipant = (tonnes: number): Participant => ({ company: "", contact: "", email: "", phone: "", vatId: "", tonnes, address: emptyAddress(), billingAddress: emptyAddress() });
function responseIssue(data: { error?: unknown; code?: unknown }, fallback: string, status: number) {
  return new AppError(typeof data.error === "string" ? data.error : fallback, status, data.code === "manual_quote_required" ? data.code : undefined);
}
function CheckoutNotice({ issue, enquiryHref }: { issue: Error; enquiryHref: string }) {
  const manual = issue instanceof AppError && issue.code === "manual_quote_required";
  return <div className={`message ${manual ? "message-info" : "message-error"}`} role={manual ? "status" : "alert"}>
    {manual && <><b>Ihr persönliches Lieferangebot</b><br /></>}{issue.message}
    {manual && <p><a className="button button-secondary" href={enquiryHref}>Persönliches Lieferangebot anfragen</a></p>}
  </div>;
}
export function Checkout({ initialProduct, community, enabled, legalVersion, initialSelection, requestOnly = false }: { requestOnly?: boolean; initialSelection?: { postcode: string; items: LoadItem[] }; initialProduct: Product; community: boolean; enabled: boolean; legalVersion: string }) {
  const [product, setProduct] = useState<Product>(initialSelection?.items[0]?.product ?? initialProduct);
  const [loadItems, setLoadItems] = useState<LoadItem[] | undefined>(initialSelection && initialSelection.items.length > 1 ? initialSelection.items : undefined);
  const [participants, setParticipants] = useState<Participant[]>(community ? [emptyParticipant(0), emptyParticipant(0), emptyParticipant(0)] : [{ ...emptyParticipant(initialSelection?.items.reduce((sum, item) => sum + item.tonnes, 0) ?? TRUCK_TONNES), address: { ...emptyAddress(), postcode: initialSelection?.postcode ?? "" } }]);
  const [separateBilling, setSeparateBilling] = useState<boolean[]>(community ? [false, false, false] : [false]);
  const [quote, setQuote] = useState<{ quote: Quote; token: string } | null>(null);
  const [postcodePrice, setPostcodePrice] = useState<{ price: PostcodePrice; token: string } | null>(null);
  const [priceError, setPriceError] = useState<Error | null>(null);
  const [pricingBusy, setPricingBusy] = useState(false);
  const [priceRefresh, setPriceRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const requestId = useRef<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const total = participants.reduce((sum, participant) => sum + participant.tonnes, 0);
  const isCommunity = participants.length > 1;
  const validTotal = Number.isSafeInteger(total) && total >= TRUCK_TONNES && total % TRUCK_TONNES === 0 && participants.every(participant => participant.tonnes > 0) && (!isCommunity || total === TRUCK_TONNES) && (!loadItems || loadItems.every(item => Number.isSafeInteger(item.tonnes) && item.tonnes >= TRUCK_TONNES && item.tonnes % TRUCK_TONNES === 0));
  const postcode = participants[0].address.postcode;
  const currentPrice = quote?.quote ?? (!isCommunity ? postcodePrice?.price : undefined);
  const offer = quote ? { kind: "quote" as const, token: quote.token } : !isCommunity && postcodePrice ? { kind: "postcode" as const, token: postcodePrice.token } : null;
  const sackPrice = currentPrice?.items?.find(item => item.product === "bags") ?? (product === "bags" && !loadItems && currentPrice ? { tonnes: total, netCents: currentPrice.netCents } : undefined);
  const priceInput = JSON.stringify({ product, postcode, tonnes: total, ...(loadItems ? { items: loadItems } : {}) });
  const canPrice = !isCommunity && validTotal && /^\d{5}$/.test(postcode);
  const enquiryHref = `mailto:info@streusalz-grosshandel.de?subject=${encodeURIComponent(`Lieferangebot für PLZ ${postcode}`)}&body=${encodeURIComponent(`Guten Tag,\n\nbitte prüfen Sie die Lieferung und erstellen Sie mir ein persönliches Angebot:\n\nGebinde: ${productLabel(product, loadItems)}\n${participants.map(participant => `${participant.tonnes} Tonnen nach PLZ ${participant.address.postcode}`).join("\n")}\n\nVielen Dank.`)}`;
  useEffect(() => {
    if (!canPrice) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setPricingBusy(true);
      try {
        const response = await fetch("/api/postcode-price", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: priceInput, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]),
        });
        const data = await response.json();
        if (!response.ok) throw responseIssue(data, "Der aktuelle Preis konnte nicht berechnet werden.", response.status);
        if (!controller.signal.aborted) { setPostcodePrice(data); setPriceError(null); }
      } catch (error) {
        if (!controller.signal.aborted) setPriceError(error instanceof AppError ? error : new Error("Preisberechnung momentan nicht möglich. Bitte versuchen Sie es erneut."));
      } finally {
        if (!controller.signal.aborted) setPricingBusy(false);
      }
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [priceInput, canPrice, priceRefresh]);
  function update(index: number, changes: Partial<Participant>, recalculate = false) {
    setParticipants(current => current.map((participant, i) => i === index ? { ...participant, ...changes } : participant));
    if (recalculate) {
      setQuote(null);
      if ((changes.tonnes !== undefined && changes.tonnes !== participants[index].tonnes) || (changes.address && changes.address.postcode !== participants[index].address.postcode)) {
        setPostcodePrice(null); setPriceError(null); setPricingBusy(false);
      }
    }
    requestId.current = null;
    setError(null);
  }
  function addParticipant() {
    if (participants.length >= 3 || loadItems) return;
    setParticipants(current => [...current, emptyParticipant(0)]);
    setSeparateBilling(current => [...current, false]);
    setQuote(null); setPostcodePrice(null); setPriceError(null); setError(null); setPricingBusy(false); requestId.current = null;
  }
  function configureLoads(items: LoadItem[]) {
    const selected = items.filter(item => item.tonnes !== 0);
    setLoadItems(selected.length > 1 ? selected : undefined);
    if (selected.length) setProduct(selected[0].product);
    update(0, { tonnes: selected.reduce((sum, item) => sum + item.tonnes, 0) }, true);
    setQuote(null); setPostcodePrice(null); setPriceError(null); setPricingBusy(false);
  }
  function tonnesFor(key: Product) {
    return loadItems?.find(item => item.product === key)?.tonnes ?? (!loadItems && product === key ? total : 0);
  }
  function removeParticipant(index: number) {
    setParticipants(current => current.filter((_, i) => i !== index).map((participant, i) => i === 0 ? { ...participant, tonnes: participant.tonnes + current[index].tonnes } : participant));
    setSeparateBilling(current => current.filter((_, i) => i !== index));
    setQuote(null); setPostcodePrice(null); setPriceError(null); setError(null); setPricingBusy(false); requestId.current = null;
  }
  function continueOrder() {
    const form = formRef.current;
    if (!form) return;
    const details = form.querySelector<HTMLInputElement>(".participant-block input:invalid");
    const next = details ?? (!quote
      ? form.querySelector<HTMLButtonElement>("#bestellabschluss button[type='button']")
      : form.querySelector<HTMLInputElement>("#bestellabschluss input:invalid") ?? form.querySelector<HTMLButtonElement>("button[type='submit']:enabled"));
    const target = next ?? form.querySelector<HTMLElement>("#bestellabschluss");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center" });
  }
  async function calculate() {
    setError(null); setQuote(null);
    const input = quoteInputSchema.safeParse({ product, ...(loadItems ? { items: loadItems } : {}), deliveries: participants.map(({ tonnes, address }) => ({ tonnes, address })) });
    if (!input.success) { setError(new Error(input.error.issues[0].message)); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input.data, ...(!isCommunity && postcodePrice ? { postcodePriceToken: postcodePrice.token } : {}) }) });
      const data = await response.json();
      if (!response.ok) throw responseIssue(data, "Der Gesamtpreis konnte nicht bestätigt werden.", response.status);
      setQuote(data);
    } catch (error) { setError(error instanceof Error ? error : new Error("Der Preisservice ist nicht erreichbar.")); }
    finally { setBusy(false); }
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!quote || !enabled) return;
    setError(null); setBusy(true);
    const data = new FormData(event.currentTarget);
    try {
      const customers = participants.map((participant, index) => ({ ...participant, billingAddress: separateBilling[index] ? participant.billingAddress : participant.address }));
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({ product, ...(loadItems ? { items: loadItems } : {}), participants: customers })));
      const signature = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      const saved = sessionStorage.getItem("streusalz-pending-request");
      if (!requestId.current && saved) {
        const previous = JSON.parse(saved);
        if (previous.signature === signature && typeof previous.id === "string") requestId.current = previous.id;
      }
      requestId.current ??= crypto.randomUUID();
      sessionStorage.setItem("streusalz-pending-request", JSON.stringify({ signature, id: requestId.current }));
      const response = await fetch("/api/orders", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product, ...(loadItems ? { items: loadItems } : {}), participants: customers,
          quoteToken: quote.token, requestId: requestId.current, legalVersion,
          businessAccepted: data.get("business") === "on", termsAccepted: data.get("terms") === "on",
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Die Bestellung konnte nicht abgeschlossen werden.");
      sessionStorage.setItem("streusalz-receipt", JSON.stringify({ number: result.number, mailPending: result.mailPending }));
      sessionStorage.removeItem("streusalz-pending-request");
      router.push("/danke");
    } catch (error) { setError(error instanceof Error ? error : new Error("Keine Verbindung. Bitte versuchen Sie es erneut. Dieselbe Anfrage wird nicht doppelt bestellt.")); }
    finally { setBusy(false); }
  }
  const addressFields = (index: number, billing: boolean) => {
    const key = billing ? "billingAddress" : "address";
    const address = participants[index][key];
    return <>
      <label className="field field-full">{billing ? "Rechnungsanschrift" : "Lieferanschrift"}: Straße und Hausnummer<input autoComplete={billing ? "billing street-address" : "shipping street-address"} required maxLength={160} value={address.street} onChange={event => update(index, { [key]: { ...address, street: event.target.value } }, !billing)} /></label>
      <label className="field">Postleitzahl<input id={isCommunity && index === 0 && !billing ? "liefer-plz" : undefined} required inputMode="numeric" pattern="[0-9]{5}" maxLength={5} autoComplete={billing ? "billing postal-code" : "shipping postal-code"} value={address.postcode} onChange={event => update(index, { [key]: { ...address, postcode: event.target.value } }, !billing)} /></label>
      <label className="field">Ort<input required maxLength={160} autoComplete={billing ? "billing address-level2" : "shipping address-level2"} value={address.city} onChange={event => update(index, { [key]: { ...address, city: event.target.value } }, !billing)} /></label>
    </>;
  };
  const productOptions = <div className="product-options">{(Object.keys(PRODUCTS) as Product[]).map(key => isCommunity ? <label className="product-option" key={key}><input type="radio" name="product" value={key} checked={product === key} onChange={() => { setProduct(key); setLoadItems(undefined); setQuote(null); setPostcodePrice(null); setPriceError(null); setError(null); setPricingBusy(false); requestId.current = null; }} /><b>{PRODUCTS[key].shortName}</b><span>{PRODUCTS[key].unit}</span><strong>Preis inkl. Lieferung</strong></label> : <label className={`product-option field${tonnesFor(key) > 0 ? " product-option-selected" : ""}`} key={key}><b>{PRODUCTS[key].shortName}</b><span>{PRODUCTS[key].unit} · 24 t je Ladung</span><span>Anzahl</span><input aria-label={`${PRODUCTS[key].shortName}: Anzahl der 24-t-Ladungen`} required type="number" min={0} step={1} value={tonnesFor(key) / TRUCK_TONNES} onChange={event => configureLoads((Object.keys(PRODUCTS) as Product[]).map(current => ({ product: current, tonnes: current === key ? Number(event.target.value) * TRUCK_TONNES : tonnesFor(current) })))} /><span className="field-help">{tonnesFor(key)} t · {key === "bags" ? `${tonnesFor(key)} Paletten · ${tonnesFor(key) * 40} Säcke` : `${tonnesFor(key)} BigBags`}</span></label>)}</div>;
  const postcodeField = <label className="field">Liefer-PLZ<input id="liefer-plz" required={requestOnly} placeholder="z. B. 55118" inputMode="numeric" pattern="[0-9]{5}" maxLength={5} autoComplete="shipping postal-code" value={postcode} onChange={event => update(0, { address: { ...participants[0].address, postcode: event.target.value } }, true)} /></label>;
  const totalLine = <div className="summary-row"><span>Gesamtmenge</span><strong>{total} Tonnen · {validTotal ? `${total / TRUCK_TONNES} Lkw-Ladung${total === TRUCK_TONNES ? "" : "en"}` : "Menge prüfen"}</strong></div>;
  const requestBusy = canPrice && !offer && !priceError;
  return <div className="container checkout-layout">
    {requestOnly ? <section className="panel inquiry-selection">
      <h2>Menge und Lieferort</h2>
      <p>Pro Lkw liefern wir 24 Tonnen. Tragen Sie bei der nicht benötigten Gebindeart eine 0 ein.</p>
      <OfferRequest expanded enabled={enabled} offer={offer} pricing={requestBusy}
        validTotal={validTotal} postcodeField={postcodeField}
        priceError={priceError ? <CheckoutNotice issue={priceError} enquiryHref={enquiryHref} /> : null}
        retry={() => { setPriceError(null); setPriceRefresh(v => v + 1); }}>
        {productOptions}
        {totalLine}
      </OfferRequest>
      <p className="fine-print">Mehrere Lieferadressen? <Link className="text-link" href="/bestellen?gemeinschaft=1">Gemeinschaftsbestellung berechnen</Link></p>
    </section> : <form ref={formRef} onSubmit={submit}>
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <section className="panel"><p className="eyebrow">01 · MENGE & PREIS</p><h2>Was benötigen Sie?</h2><p>{isCommunity ? "Wählen Sie eine Gebindeart für die gemeinsame 24-Tonnen-Ladung." : "Wählen Sie je Gebindeart die Anzahl der 24-Tonnen-Ladungen. Mit 0 wählen Sie eine Gebindeart ab."}</p>{productOptions}
        {!isCommunity && <>
          <div className="field-grid">
            <label className="field">Menge in Tonnen<input aria-label="Menge in Tonnen" readOnly value={total} aria-describedby="load-quantity-help" /><span className="field-help" id="load-quantity-help">Gesamtmenge aus Ihrer Auswahl · 24 t je Lkw-Ladung</span></label>
            {postcodeField}
          </div>
          {loadItems && <p className="fine-print">Beispiel: 24 t BigBags + 24 t 25-kg-Sackware = 48 t in einer Bestellung, geliefert mit zwei Lkw. Sie erhalten eine gemeinsame Rechnung.</p>}
          <button type="button" className="button full-width" disabled={!validTotal || !/^\d{5}$/.test(postcode) || pricingBusy} onClick={() => { setQuote(null); setPostcodePrice(null); setPriceError(null); setPriceRefresh(current => current + 1); }}>Aktuellen Preis anzeigen ↗</button>
          {!currentPrice && <p className="fine-print">PLZ eingeben – Ihr aktueller Preis inklusive Lieferung erscheint automatisch. Unser Angebot ist freibleibend, solange der Vorrat reicht. Straße und Hausnummer innerhalb derselben PLZ ändern ihn nicht. PLZ-Koordinaten: <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>).</p>}
          {pricingBusy && <p role="status">Ihr aktueller Preis wird berechnet …</p>}
          {postcodePrice && <div className="message message-success price-success" role="status"><b>Aktueller Preis inkl. Lieferung: {money(postcodePrice.price.netCents)} netto</b><br />Gesamtpreis für {total} Tonnen nach {postcode}, zzgl. 19 % MwSt.</div>}
          {postcodePrice && <button className="offer-jump" type="button" onClick={() => document.getElementById("offer-toggle")?.click()}>Unverbindliches Angebot per E-Mail</button>}
          {priceError && <CheckoutNotice issue={priceError} enquiryHref={enquiryHref} />}
        </>}
        {totalLine}
        {!validTotal && <div className="message message-error" role="alert">{isCommunity ? <>Eine Gemeinschaftsbestellung teilt genau 24 Tonnen einer Gebindeart. Bitte unten bei jedem Auftraggeber die Teilmenge im Feld „Menge in vollen Tonnen“ eintragen. <a href="#teilmenge-0" className="text-link">Zur Mengeneingabe ↓</a></> : "Je Gebindeart sind volle 24-Tonnen-Ladungen erforderlich: 24, 48, 72 … Tonnen. Bitte Ihre Bestellmenge anpassen."}</div>}
      </section>
      <section className="panel"><p className="eyebrow">{isCommunity ? "02 · AUFTRAGGEBER & LIEFERADRESSEN" : "02 · RECHNUNGSEMPFÄNGER & LIEFERADRESSE"}</p><h2>{isCommunity ? "Ihre Bestellgemeinschaft" : "Ihr Unternehmen oder Ihre Einrichtung"}</h2><p>{isCommunity ? "Jeder Auftraggeber erhält seine eigene Rechnung für seinen Gesamtpreis inklusive Lieferung." : "Sie bestellen für ein Unternehmen oder einen öffentlichen Auftraggeber und erhalten eine Rechnung. Die Lieferanschrift gilt auch als Rechnungsanschrift, sofern Sie keine abweichende angeben."} Lieferung nur innerhalb Deutschlands.</p>
        {participants.map((participant, index) => <div className="participant-block" key={index}>
          <div className="participant-heading"><h3>{isCommunity ? `${String.fromCharCode(65 + index)} · Auftraggeber & Lieferung` : "Rechnungsempfänger & Lieferung"}</h3>{index > 0 && <button type="button" className="button button-secondary button-small" onClick={() => removeParticipant(index)}>Entfernen</button>}</div>
          <div className="field-grid">
            <label className="field field-full">Name des Unternehmens / der Einrichtung<input required maxLength={160} autoComplete="organization" value={participant.company} onChange={event => update(index, { company: event.target.value })} /></label>
            <label className="field">Ansprechperson<input required maxLength={160} autoComplete="name" value={participant.contact} onChange={event => update(index, { contact: event.target.value })} /></label>
            {isCommunity && <label className="field">Menge in vollen Tonnen<input id={`teilmenge-${index}`} required type="number" min={1} step={1} value={participant.tonnes || ""} onChange={event => update(index, { tonnes: Number(event.target.value) }, true)} /><span className="field-help">{product === "bags" ? `${participant.tonnes} Paletten · ${participant.tonnes * 40} Säcke` : `${participant.tonnes} BigBags`}</span></label>}
            <label className="field">E-Mail-Adresse<input required type="email" maxLength={254} autoComplete="email" value={participant.email} onChange={event => update(index, { email: event.target.value })} /></label>
            <label className="field">Telefon für die Lieferabstimmung<input required type="tel" minLength={5} maxLength={40} autoComplete="tel" value={participant.phone} onChange={event => update(index, { phone: event.target.value })} /></label>
            {addressFields(index, false)}
            <label className="field field-full">USt-IdNr. (optional)<input maxLength={30} value={participant.vatId} onChange={event => update(index, { vatId: event.target.value })} /></label>
          </div>
          <label className="checkbox"><input type="checkbox" checked={!!separateBilling[index]} onChange={event => { setSeparateBilling(current => current.map((value, i) => i === index ? event.target.checked : value)); requestId.current = null; }} />Abweichende Rechnungsanschrift</label>
          {separateBilling[index] && <div className="field-grid">{addressFields(index, true)}</div>}
        </div>)}
        <details open={community || isCommunity}>
          <summary>Sonderfall: Gemeinschaftsbestellung mit weiteren Auftraggebern</summary>
          <p>Bis zu drei Auftraggeber teilen eine 24-Tonnen-Ladung einer Gebindeart. Geben Sie die Teilmenge je Teilnehmer in vollen Tonnen selbst an. Alle Adressen müssen untereinander höchstens 20 Straßenkilometer auseinanderliegen. Jeder Auftraggeber erhält seine eigene Rechnung.</p>
          {loadItems && <p className="message message-info">Für eine Gemeinschaftsbestellung wählen Sie bitte eine einzelne Gebindeart. Mehrere unterschiedlich beladene Lkw sind als Einzelbestellung mit einer Lieferadresse möglich.</p>}
          {participants.length < 3 && <button className="button button-secondary full-width" type="button" disabled={!!loadItems} onClick={addParticipant}>+ Weiteren Auftraggeber hinzufügen</button>}
        </details>
      </section>
      <section id="bestellabschluss" tabIndex={-1} className="panel"><p className="eyebrow">03 · PREIS & ABSCHLUSS</p><h2>Erst Klarheit. Dann bestellen.</h2><p>{isCommunity ? "Ihr Gesamtpreis enthält die Lieferung an alle angegebenen Adressen. Jeder Auftraggeber sieht seinen eigenen Rechnungsbetrag." : "Wir prüfen Ihre Liefer-PLZ und übernehmen Straße, Hausnummer und Ort wie eingegeben. Die genaue Lieferbarkeit klären wir anschließend mit Ihnen. Ihr angezeigter PLZ-Preis bleibt bei gleicher Menge und Gebindeart unverändert."}</p><button className="button full-width" type="button" disabled={!validTotal || pricingBusy} onClick={calculate}>{isCommunity ? "Lieferadresse prüfen" : "PLZ prüfen"} & Gesamtpreis bestätigen ↗</button>
        {quote && <><div className="message message-success price-success" role="status"><b>{isCommunity ? "Lieferadressen bestätigt." : "Lieferadresse übernommen."}</b> Ihr Gesamtpreis inklusive Lieferung ist bestätigt. Sie können jetzt bestellen.</div><p className="fine-print">{isCommunity ? "Die bestätigten Lieferadressen" : "Ihre eingegebene Lieferadresse"} finden Sie in der Preisübersicht. Angebot freibleibend, solange der Vorrat reicht. Liefertermin nach Vereinbarung.</p></>}
        <label className="checkbox"><input name="business" type="checkbox" required /><span>{isCommunity ? "Ich bestelle ausschließlich für Unternehmen oder öffentliche Auftraggeber und bin zur Bestellung für alle angegebenen Auftraggeber berechtigt. Alle Mengen und Lieferadressen sind mit den Teilnehmern abgestimmt." : "Ich bestelle für ein Unternehmen oder einen öffentlichen Auftraggeber und bin zur Bestellung für den angegebenen Auftraggeber berechtigt. Ich bestelle nicht als Privatkunde."}</span></label>
        <label className="checkbox"><input name="terms" type="checkbox" required /><span>Ich akzeptiere die <Link href="/agb" target="_blank">AGB</Link> und stimme dem Versand von Rechnungen und Lieferscheinen als PDF per E-Mail zu. Die <Link href="/datenschutz" target="_blank">Datenschutzhinweise</Link>, auch zur Adressprüfung und Routenberechnung, habe ich gelesen.</span></label>
        <p className="fine-print">Mit Ihrer Bestellung geben Sie ein verbindliches Kaufangebot ab. Für Unternehmer und öffentliche Auftraggeber besteht kein gesetzliches Widerrufsrecht.</p>
        <p className="fine-print">Kauf auf Rechnung. Zahlungsziel: 14 Tage nach tatsächlicher Lieferung. Zahlbar ohne Abzug. Kein Skonto. Nach Bestellung erhalten Sie eine Eingangsbestätigung. Wir stimmen die Lieferung mit Ihnen ab; anschließend erhalten Sie Ihre Auftragsbestätigung und Rechnung per E-Mail. Lkw-Zufahrt und Entladung sind vorab abzustimmen.</p>
        <button type="submit" className="button full-width" disabled={!quote || !enabled}>{quote ? `Zahlungspflichtig bestellen · ${money(quote.quote.grossCents)}` : "Zahlungspflichtig bestellen"}</button>
        {!enabled && <div className="message message-info">Die Online-Bestellung ist in dieser Vorschau gesperrt. Wir beraten Sie gerne unter <a href="mailto:info@streusalz-grosshandel.de">info@streusalz-grosshandel.de</a>.</div>}
      </section>
    </fieldset>
    {busy && <p className="loading-label" role="status">Ihre Anfrage wird verarbeitet. Bitte warten …</p>}
    {error && <CheckoutNotice issue={error} enquiryHref={enquiryHref} />}
  </form>}<aside className={`panel quote-summary${currentPrice ? " message-success price-success" : ""}`} aria-label="Preisübersicht" aria-live="polite"><p className="eyebrow">ALLES AUF EINEN BLICK</p><h2>Aktueller Preis inkl. Lieferung</h2><div className="summary-row"><span>Gebinde</span><b>{productLabel(product, loadItems)}</b></div><div className="summary-row"><span>Gesamtmenge</span><b>{total} t</b></div><div className="summary-row"><span>{isCommunity ? "Lieferadressen / Rechnungen" : "Lieferadresse / Rechnung"}</span><b>{participants.length}</b></div>
    <div className="summary-row"><span>Pro Tonne netto inkl. Lieferung{loadItems && " (Durchschnitt)"}</span><b>{currentPrice ? money(currentPrice.netCents / total) : isCommunity ? "Adressen prüfen" : "PLZ eingeben"}</b></div>
    {loadItems?.map(item => { const priced = currentPrice?.items?.find(entry => entry.product === item.product); return <div className="summary-row" key={item.product}><span>{item.tonnes} t {PRODUCTS[item.product].shortName} · pro Tonne netto inkl. Lieferung</span><b>{priced ? money(priced.netCents / priced.tonnes) : "PLZ eingeben"}</b></div>; })}
    {(product === "bags" || loadItems) && <div className="summary-row"><span>Pro 25-kg-Sack netto inkl. Lieferung</span><b>{sackPrice ? money(sackPrice.netCents / (sackPrice.tonnes * 40)) : isCommunity ? "Adressen prüfen" : "PLZ eingeben"}</b></div>}
    {currentPrice ? <>
      <div className="summary-row summary-total"><span>Gesamt netto inkl. Lieferung</span><b>{money(currentPrice.netCents)}</b></div>
      <div className="summary-row"><span>19 % MwSt.</span><b>{money(currentPrice.vatCents)}</b></div>
      <div className="summary-row"><span>Gesamt brutto inkl. Lieferung</span><span>{money(currentPrice.grossCents)}</span></div>
      {quote?.quote.lines.map((line, index) => <div className="quote-line" key={index}><h3>{isCommunity && `${String.fromCharCode(65 + index)} · `}{participants[index].company || (isCommunity ? `Auftraggeber ${index + 1}` : "Ihr Unternehmen / Ihre Einrichtung")} · {line.tonnes} t</h3><p>{line.resolvedAddress}</p><div className="summary-row"><span>{isCommunity ? "Teilrechnung brutto inkl. Lieferung" : "Rechnung brutto inkl. Lieferung"}</span><b>{money(line.grossCents)}</b></div><p>Lieferzeit: <b>{deliveryEstimate(line)}</b></p></div>)}
    </> : <div className="message message-info">{isCommunity ? "Geben Sie Lieferadressen und Mengen ein und berechnen Sie Ihren Gesamtpreis inklusive Lieferung." : requestOnly ? "Geben Sie Ihre Liefer-PLZ ein, um den Preis inklusive Lieferung zu sehen." : "Geben Sie Ihre Liefer-PLZ ein. Ihr aktueller Preis inklusive Lieferung erscheint automatisch."}</div>}
    {!requestOnly && currentPrice && <button type="button" className="button full-width" aria-controls="bestellabschluss" disabled={busy || pricingBusy} onClick={continueOrder}>Jetzt bestellen <span aria-hidden="true">↗</span></button>}
    {!requestOnly && offer && <OfferRequest key={offer.token} offer={offer} enabled={enabled} />}
    {requestOnly && !currentPrice && <p className="fine-print">PLZ-Koordinaten von <a className="text-link" href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>).</p>}
    <p className="fine-print">Angebot freibleibend, solange der Vorrat reicht. Alle Preise inklusive Lieferung. Nettopreise zzgl. 19 % MwSt.; der Bruttobetrag enthält die Umsatzsteuer. Einzelpreise sind auf Cent gerundet; maßgeblich ist der Gesamtpreis. Nur für Gewerbetreibende und öffentliche Auftraggeber, z. B. Städte und Gemeinden. Kein Verkauf an Privatkunden.</p>
  </aside></div>;
}
