import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { TokenScanPanel } from "@/components/TokenScanPanel";

export const metadata: Metadata = {
  title: "Killswitch Public Token Risk Scanner",
  description: "Free zero-signup token and contract risk scanner for Solana and EVM chains.",
};

export default function ScanPage() {
  return (
    <>
      <SiteHeader />
      <main className="wrap">
        <section className="hero">
          <div className="kicker">Free Public Scanner</div>
          <h1>Token and contract risk scan</h1>
          <p className="lead">
            Paste a Solana mint or EVM contract. Killswitch reads live DexScreener, RugCheck, and GoPlus data and grades
            the result LOW, MEDIUM, HIGH, or CRITICAL. Missing upstream fields stay labeled unavailable.
          </p>
        </section>
        <TokenScanPanel />
      </main>
      <SiteFooter />
    </>
  );
}
