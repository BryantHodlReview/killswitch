import type { Metadata } from "next";
import localFont from "next/font/local";
import { SentinelField } from "@/components/SentinelField";
import "./globals.css";

const sans = localFont({
  src: "../fonts/IBMPlexSans-latin.woff2",
  weight: "400 700",
  variable: "--font-sans",
  display: "swap",
});

const mono = localFont({
  src: [
    { path: "../fonts/IBMPlexMono-400.woff2", weight: "400", style: "normal" },
    { path: "../fonts/IBMPlexMono-500.woff2", weight: "500", style: "normal" },
  ],
  variable: "--font-mono",
  display: "swap",
});

const hud = localFont({
  src: "../fonts/Orbitron-latin.woff2",
  weight: "500 700",
  variable: "--font-hud",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Killswitch — Quantum Exposure Surveillance (QES)",
  description:
    "Quantum Exposure Surveillance (QES) for AI agents and trading bots. Read-only wallet checks with zero private keys, hot-wallet cap alerts, and dual-signed kill-switch webhooks.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Killswitch",
  },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" style={{ backgroundColor: "#040507", color: "#f4f6fa" }}>
      <head>
        <meta name="theme-color" content="#040507" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta property="og:title" content="Killswitch — Quantum Exposure Surveillance (QES)" />
        <meta property="og:image" content="/og.jpg" />
        <meta property="og:image:type" content="image/jpeg" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
      </head>
      <body className={`${sans.variable} ${mono.variable} ${hud.variable}`} style={{ backgroundColor: "#040507", color: "#f4f6fa" }}>
        <SentinelField />
        {children}
      </body>
    </html>
  );
}
