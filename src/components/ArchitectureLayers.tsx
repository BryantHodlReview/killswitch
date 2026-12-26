export function ArchitectureLayers() {
  return (
    <section className="section architecture-layers" aria-label="Killswitch architecture">
      <div className="kicker">How Killswitch works</div>
      <h2>Three layers, ten seconds</h2>
      <div className="grid-3">
        <article className="card">
          <div className="kicker">01 · Watchdog Core</div>
          <h3>Watch the bot, not the keys</h3>
          <p className="muted">
            Read-only bot heartbeats, Drain Velocity Radar for a 35% or greater balance drop, Key-Leak Guard that returns
            400 SECRET_LEAK_BLOCKED, SHA-256 hash-chained audit logs, and dual-hash signed kill-switch webhooks.
          </p>
        </article>
        <article className="card">
          <div className="kicker">02 · Surveillance & Threat Graph</div>
          <h3>See exposure and shared risk</h3>
          <p className="muted">
            Zero-signup 10-chain Quantum Exposure Surveillance scanner, the Live Public QES Threat Feed, and Cross-Wallet
            Threat-Graph Correlation with one-click Trip Linked Kill Switches.
          </p>
        </article>
        <article className="card">
          <div className="kicker">03 · Open Ecosystem</div>
          <h3>Open probe and public status</h3>
          <p className="muted">
            Open-source MIT probe, embeddable Protected by Killswitch live SVG badges, a 30-day free trial with SOL, USDC,
            and ZEC support, and transparent public security disclosures. Proof-of-Human checks remain Coming Soon.
          </p>
        </article>
      </div>
    </section>
  );
}
