import type { Metadata } from "next";
import Link from "next/link";
import { Checkout } from "@/components/checkout";
import { isLiveReady } from "@/lib/config";

export const metadata: Metadata = {
  title: "Streusalz anfragen und Angebot per E-Mail erhalten",
  description: "Angebot für Streusalz ab 24 Tonnen anfordern. Preis inklusive Lieferung für Ihre PLZ berechnen und als PDF erhalten.",
  alternates: { canonical: "/anfrage" },
};

export default function OfferPage() {
  return <main id="main">
    <div className="page-intro"><div className="container">
      <div className="breadcrumbs"><Link href="/">Startseite</Link> / Anfrage</div>
      <p className="eyebrow">UNVERBINDLICHE ANFRAGE</p>
      <h1>Ihr Angebot per E-Mail</h1>
      <p>Wählen Sie Gebinde und Menge und geben Sie Ihre Liefer-PLZ ein. Sie sehen sofort den Preis inklusive Lieferung und können Ihr Angebot als PDF anfordern. Damit bestellen Sie noch nichts.</p>
    </div></div>
    <Checkout requestOnly initialProduct="bigbag" community={false} enabled={isLiveReady()} legalVersion="" />
  </main>;
}
