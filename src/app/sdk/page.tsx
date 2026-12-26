import type { Metadata } from "next";
import Link from "next/link";
import { SdkTemplates } from "@/components/SdkTemplates";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";

export const metadata: Metadata = {
  title: "Killswitch Bot SDK",
  description: "Drop-in Killswitch heartbeat SDK and starter templates for Node, TypeScript, and Python bots.",
};

export default function SdkPage() {
  return (
    <>
      <SiteHeader />
      <main className="wrap">
        <section className="hero">
          <div className="kicker">3-Line Drop-In SDK</div>
          <h1>Connect a bot in three lines</h1>
          <p className="lead">
            Zero-dependency MIT SDK files live in <code>agent/killswitch_sdk.ts</code> and{" "}
            <code>agent/killswitch_sdk.py</code>. Copy a starter, send heartbeats, and verify HMAC-SHA256 kill-switch
            signatures before acting on a webhook.
          </p>
        </section>
        <SdkTemplates />
        <section className="section card">
          <h2>Files</h2>
          <p className="muted">
            TypeScript uses native <code>fetch</code> and <code>node:crypto</code>. Python uses only the standard
            library. Both clients expose heartbeat reporting and constant-time signature checks.
          </p>
          <div className="hero-actions">
            <Link href="/status" className="btn">
              Live status
            </Link>
            <Link href="/token" className="btn">
              Token verification
            </Link>
            <Link href="/docs" className="btn btn-ghost">
              Docs
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
