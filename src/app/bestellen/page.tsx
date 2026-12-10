import type { Metadata } from "next";
import Link from "next/link";
import { TRUCK_TONNES, type LoadItem } from "@/lib/catalog";
import { Checkout } from "@/components/checkout";
import { isLiveReady, isSiteIndexable } from "@/lib/config";
import { legalTexts } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Bestellen & Preis inkl. Lieferung",
  alternates: { canonical: "/bestellen" },
  robots: { index: isSiteIndexable() && isLiveReady(), follow: isSiteIndexable() },
};
export default async function OrderPage({ searchParams }: { searchParams: Promise<{ produkt?: string; gemeinschaft?: string; plz?: string; bigbags?: string; sackware?: string }> }) {
  const params = await searchParams;
  const loads = (v: unknown) => typeof v === "string" && /^[1-9][0-9]{0,8}$/.test(v) ? Number(v) * TRUCK_TONNES : 0;
  const requested: LoadItem[] = [{ product: "bigbag", tonnes: loads(params.bigbags) }, { product: "bags", tonnes: loads(params.sackware) }];
  const items = requested.filter(item => item.tonnes > 0);
  const initialSelection = params.gemeinschaft !== "1" && typeof params.plz === "string" && /^\d{5}$/.test(params.plz) && items.length ? { postcode: params.plz, items } : undefined;
  return <main id="main"><div className="page-intro"><div className="container"><div className="breadcrumbs"><Link href="/">Startseite</Link> / Bestellung</div><p className="eyebrow">KLAR KALKULIERT. AUF RECHNUNG.</p><h1>Ihr Wintervorrat.<br />Ihre Konditionen.</h1><p>{params.gemeinschaft === "1" ? "Planen Sie Ihre gemeinsame Lieferung mit bis zu drei Unternehmen oder öffentlichen Auftraggebern und separaten Rechnungen." : "Bestellen Sie für Ihr Unternehmen oder Ihre öffentliche Einrichtung: ein Rechnungsempfänger, eine Lieferadresse."} Prüfen Sie sämtliche Kosten vor dem Abschluss.</p></div></div><Checkout initialSelection={initialSelection} initialProduct={params.produkt === "bags" ? "bags" : "bigbag"} community={params.gemeinschaft === "1"} enabled={isLiveReady()} legalVersion={legalTexts().version} /></main>;
}
