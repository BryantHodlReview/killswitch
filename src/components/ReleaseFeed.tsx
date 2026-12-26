const RELEASES = [
  {
    version: "v2.2",
    title: "Free Public Token & Contract Risk Scanner (/scan) & Live Interactive Attack Simulator (/simulate)",
  },
  {
    version: "v2.1",
    title: "Official /token Anti-Scam Hub, Public /status Wall & 3-Line Bot SDK (Node/TS + Python)",
  },
  {
    version: "v2.0",
    title: "Instant Telegram & Discord Alert Channels + Custom Auto-Trip Rules Engine",
  },
  {
    version: "v1.9",
    title: 'Live Public QES Threat Feed & Embeddable "Protected by Killswitch" Badges',
  },
  {
    version: "v1.8",
    title: "Cross-Wallet Threat-Graph Correlation",
  },
  {
    version: "v1.7",
    title: "Public Zero-Signup QES Wallet Scanner + Shareable X Threat Card",
  },
  {
    version: "v1.6",
    title: "Cybersecurity Suite: Secret-Leak Guard, Tamper-Evident Audit Log & SSRF Hardening",
  },
  {
    version: "v1.5",
    title: "30-Day Free Trial, Anti-Sharing Locks & Requirements Page",
  },
  {
    version: "v1.4",
    title: "10-Chain Expansion: BNB Chain, Polygon, Optimism, Avalanche & Bitcoin QES Watch",
  },
] as const;

export function ReleaseFeed() {
  return (
    <section className="release-feed" aria-label="Live upgrades">
      <div className="release-feed-kicker">
        <span className="release-live">Live</span>
        Upgrades
      </div>
      <ol>
        {RELEASES.map((release) => (
          <li key={release.version}>
            <span className="release-version">{release.version}</span>
            <span>{release.title}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
