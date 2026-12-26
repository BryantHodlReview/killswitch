import type { Metadata } from "next";
import { AttackSimulator } from "@/components/AttackSimulator";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";

export const metadata: Metadata = {
  title: "Killswitch Interactive Attack Simulator",
  description: "Interactive sandbox with synthetic scenarios and the real Killswitch defense engine.",
};

export default function SimulatePage() {
  return (
    <>
      <SiteHeader />
      <main className="wrap">
        <section className="hero">
          <div className="kicker">10-second sandbox</div>
          <h1>Interactive Sandbox — Synthetic Scenarios, Real Killswitch Defense Engine</h1>
          <p className="lead">
            These three drills use labeled synthetic inputs. Drain math, secret blocking, threat-graph correlation,
            HMAC-SHA256 kill-switch signatures, and SHA-256 audit hashes come from the live Killswitch engine. Nothing
            here is customer data.
          </p>
        </section>
        <AttackSimulator />
      </main>
      <SiteFooter />
    </>
  );
}
