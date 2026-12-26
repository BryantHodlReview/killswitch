export function QesFront({ compact = false }: { compact?: boolean }) {
  return (
    <section className={`qes-front${compact ? " qes-front-compact" : ""}`} aria-label="Quantum Exposure Surveillance">
      <div className="qes-hero-title">
        <span className="qes-hero-tag">QES</span>
        <strong>QUANTUM EXPOSURE SURVEILLANCE</strong>
      </div>
      <p className="qes-lead">
        QES watches public wallets for keys that a future quantum computer could attack, and for too much value sitting in those exposed hot wallets. Zero private keys · Read-only privacy.
      </p>
      {compact ? null : (
        <div className="qes-grid">
          <article>
            <h3>Public-Key Exposure Scan</h3>
            <p>
              Checks watched wallets on 10 live chains: Solana, Base, Ethereum, Arbitrum, World Chain, BNB Chain, Polygon, Optimism, Avalanche, and Bitcoin. Solana Ed25519 keys are always exposed on-chain. An EVM address exposes its secp256k1 public key as soon as it sends its first outgoing transaction. A Taproot Bitcoin address exposes its public key directly. Legacy, P2SH, and SegWit Bitcoin addresses stay hash-shielded until they spend.
            </p>
          </article>
          <article>
            <h3>Hot-Wallet Cap Alerts</h3>
            <p>
              Watches exposed hot bot wallets against a balance cap you set. If an exposed wallet holds more than that cap, Killswitch raises an alert.
            </p>
          </article>
          <article>
            <h3>Quantum-Resistant Webhook Signing</h3>
            <p>
              Kill-switch alerts keep the standard HMAC-SHA256 signature and also send <code>X-Killswitch-QES-Sig</code>, a keyed SHA3-512 signature over the same timestamp and body.
            </p>
          </article>
        </div>
      )}
    </section>
  );
}
