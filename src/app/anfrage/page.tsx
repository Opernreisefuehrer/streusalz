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
  return <main id="main" className="inquiry-page">
    <div className="page-intro" id="angebot"><div className="container">
      <div className="breadcrumbs"><Link href="/">Startseite</Link> / Anfrage</div>
      <h1>Ihr Angebot per E-Mail</h1>
      <p>Wie viel Streusalz benötigen Sie und wohin dürfen wir liefern?<br />Gerne erstellen wir Ihnen ein unverbindliches Angebot.</p>
    </div></div>
    <Checkout requestOnly initialProduct="bigbag" community={false} enabled={isLiveReady()} legalVersion="" />
  </main>;
}
