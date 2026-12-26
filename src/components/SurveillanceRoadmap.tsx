export function SurveillanceRoadmap() {
  return (
    <section className="section surveillance-roadmap" aria-label="Whole-Security Surveillance roadmap">
      <div className="kicker">WHOLE-SECURITY SURVEILLANCE</div>
      <h2>Whole-Security Surveillance</h2>
      <p className="muted">
        Tamper-evident audit trails are live in v1.6. Cross-wallet threat-graph correlation is live in v1.8. Optional
        proof-of-human operator kill-switch checks remain coming soon.
      </p>
      <div className="qes-grid">
        <article>
          <h3>Cross-Wallet Threat-Graph Correlation · LIVE in v1.8</h3>
          <p>
            Live multi-chain correlation of real on-chain counterparties across watched bot wallets. Shared spenders raise
            ELEVATED blast-radius risk, and flagged drainers or drain-linked counterparties raise CRITICAL.
          </p>
        </article>
        <article>
          <h3>Operator Proof-of-Human Kill-Switch Checks · Coming Soon</h3>
          <p>
            Planned optional cryptographic human-operator verification hooks, including World ID-compatible checks, so a
            compromised script cannot disarm a triggered kill switch.
          </p>
        </article>
        <article>
          <h3>Tamper-Evident Surveillance Audit Trails · LIVE in v1.6</h3>
          <p>
            Live SHA-256 hash-chained audit logs for secret-leak blocks, QES grade changes, drain spikes, SSRF blocks,
            rate-limit abuse, shared-key conflicts, trial expiry, flagged counterparties, threat-graph trips, and
            kill-switch triggers, alert-channel changes, alert dispatches, and auto-trip events.
          </p>
        </article>
      </div>
    </section>
  );
}
