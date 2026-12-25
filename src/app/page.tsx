import Link from "next/link";
import { LandingDemo } from "@/components/LandingDemo";
import { Quickstart } from "@/components/Quickstart";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";

export default function HomePage() {
  return (
    <>
      <SiteHeader />
      <main className="wrap">
        <section className="hero">
          <div className="kicker">Independent watchdog for AI agents and trading bots</div>
          <h1>Verify your bots. Don&apos;t trust them.</h1>
          <p className="lead">
            Killswitch catches silent, broken, or lying bots. It enforces hard safety rules, watches public
            Solana and Base wallets read-only, and fires instant alerts plus HMAC-SHA256 signed kill-switch
            webhooks.
          </p>
          <div className="hero-actions">
            <Link href="/signup" className="btn btn-primary">
              Free Tier — Monitor 1 Bot Free
            </Link>
            <Link href="/login" className="btn">
              Log in
            </Link>
            <Link href="/docs" className="btn btn-ghost">
              Read the docs
            </Link>
          </div>
        </section>

        <section className="section">
          <h2>Live demo preview</h2>
          <p className="muted">Seeded sample bots in Green, Warning, Down, and Kill-Switch Armed states. Click a card to inspect it.</p>
          <div style={{ marginTop: 16 }}>
            <LandingDemo />
          </div>
        </section>

        <section className="section grid-3">
          <article className="card">
            <h3>Catch silent or lying bots</h3>
            <p className="muted">Heartbeats go stale on a timeout you set. Duplicate identical events inside the spam window get flagged so a looping bot cannot hide behind noise.</p>
          </article>
          <article className="card">
            <h3>Hard safety rules</h3>
            <p className="muted">Market-cap floors, max outflow caps, and custom checks. A critical breach arms the kill-switch and sends a signed webhook. Killswitch never stops a process itself.</p>
          </article>
          <article className="card">
            <h3>Read-only chain watch</h3>
            <p className="muted">Add a public Solana or Base address. Run Check Now queries public RPCs for native balance and recent outgoing transfers. No private keys, ever.</p>
          </article>
        </section>

        <section className="section">
          <h2>2-minute quickstart</h2>
          <p className="muted">Create a bot, copy its token, and send a heartbeat. Full probe setup is on the docs page.</p>
          <div className="card" style={{ marginTop: 16 }}>
            <Quickstart />
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
