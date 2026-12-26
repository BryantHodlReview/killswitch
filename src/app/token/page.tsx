import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { X_ACCOUNT_URL } from "@/lib/links";

export const metadata: Metadata = {
  title: "Killswitch $KSW Fair-Launch Verification · Anti-Scam Hub",
  description:
    "Official Killswitch $KSW contract-address verification. No $KSW contract address exists yet. Anyone posting a CA before launch is a scam.",
};

const FAIR_LAUNCH_ROWS = [
  { label: "Proposed Ticker", value: "$KSW (Solana)" },
  {
    label: "Launch Structure",
    value: "100% Fair Launch (no presale, no VC allocation, no team dump)",
  },
  {
    label: "Supply & Controls",
    value:
      "Fixed supply (1,000,000,000), Mint Authority Revoked, Freeze Authority Revoked, LP Burned/Locked, 0% Transfer Tax",
  },
  {
    label: "Live Product Pre-TGE",
    value: "Killswitch v2.1 live across 10 chains before launch (not a pitch deck)",
  },
] as const;

export default function TokenPage() {
  return (
    <>
      <SiteHeader />
      <main className="wrap token-page">
        <section className="hero">
          <div className="kicker">Fair-Launch Verification</div>
          <h1>Killswitch ($KSW) Fair-Launch Verification & Anti-Scam Hub</h1>
          <p className="lead">
            This page is the official public record for $KSW launch status. It does not sell tokens or make financial
            claims.
          </p>
        </section>

        <section className="section card token-ca-box" aria-label="Contract address verification">
          <div className="kicker">Contract Address Verification</div>
          <p className="token-ca-status">STATUS: NOT YET DEPLOYED — TARGET WINDOW: JAN 2–3, 2027 (PT)</p>
          <p className="token-ca-warning">
            No <strong>$KSW</strong> contract address exists yet. Anyone DMing or posting a CA before launch is a scam.
            When deployed, the ONLY official contract address will appear on this page (
            <strong>killswitch.apps.grok.bot/token</strong>) and in <strong>@killswitch5bot</strong>&apos;s pinned X post.
          </p>
          <p className="muted">
            Official channels: this page and{" "}
            <a href={X_ACCOUNT_URL} target="_blank" rel="noopener noreferrer">
              @killswitch5bot
            </a>
            . Ignore unsolicited contract addresses from any other source.
          </p>
        </section>

        <section className="section card">
          <h2>Fair-Launch Parameters</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Parameter</th>
                  <th>Published value</th>
                </tr>
              </thead>
              <tbody>
                {FAIR_LAUNCH_ROWS.map((row) => (
                  <tr key={row.label}>
                    <td>{row.label}</td>
                    <td>{row.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="section card">
          <h2>Disclaimer</h2>
          <p className="muted">
            $KSW is a community/ecosystem token. It is not an investment contract, not an offer to sell securities, and
            not financial advice. This page publishes launch parameters only. It does not describe returns, allocations
            for buyers, or any third-party endorsement. Killswitch is an independent product and does not claim official
            partnerships with OpenAI, Palantir, Zcash, Worldcoin/World, or $SKYNET.
          </p>
          <p className="muted">
            Killswitch the product is live today as a read-only watchdog. Token launch timing can change. Until a
            contract address is published here, treat every circulating CA as fraudulent.
          </p>
          <div className="hero-actions">
            <Link href="/status" className="btn">
              Live status
            </Link>
            <Link href="/sdk" className="btn">
              Bot SDK
            </Link>
            <Link href="/" className="btn btn-ghost">
              Public QES Scanner
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
