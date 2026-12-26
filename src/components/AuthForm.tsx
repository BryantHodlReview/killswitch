"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [acceptedRequirements, setAcceptedRequirements] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (mode === "signup" && !acceptedRequirements) {
      setError("Read and agree to the Requirements & Restrictions to start a trial.");
      return;
    }
    setBusy(true);
    setError("");
    const res = await fetch(mode === "login" ? "/api/auth/login" : "/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        mode === "signup" ? { email, password, acceptedRequirements: true } : { email, password },
      ),
    });
    const data = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.error || "Request failed");
      return;
    }
    router.push("/app");
    router.refresh();
  }

  async function demo() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/auth/demo", { method: "POST" });
    const data = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) {
      setError(data.error || "Demo failed");
      return;
    }
    router.push("/app");
    router.refresh();
  }

  return (
    <div className="card auth-card">
      <h1 style={{ fontSize: 32 }}>{mode === "login" ? "Log in" : "Create your account"}</h1>
      <p className="muted">
        {mode === "signup"
          ? "30-Day Free Trial: $0 for 30 days · 1 bot + 1 wallet. Demo mode loads sample bots in every status."
          : "Log in to your Killswitch dashboard. Demo mode loads sample bots in every status."}
      </p>
      <form className="form" onSubmit={submit}>
        <div>
          <label htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
          />
        </div>
        {mode === "signup" ? (
          <label className="requirements-check" htmlFor="accepted-requirements">
            <input
              id="accepted-requirements"
              type="checkbox"
              checked={acceptedRequirements}
              onChange={(e) => setAcceptedRequirements(e.target.checked)}
              required
            />
            <span>
              I have read and agree to the{" "}
              <Link href="/requirements">Requirements & Restrictions</Link>
            </span>
          </label>
        ) : null}
        {error ? <div className="error">{error}</div> : null}
        <div className="form-actions">
          <button className="btn btn-primary" disabled={busy || (mode === "signup" && !acceptedRequirements)} type="submit">
            {mode === "login" ? "Log in" : "Start 30-day trial"}
          </button>
          <button className="btn" disabled={busy} type="button" onClick={demo}>
            Try Demo
          </button>
        </div>
      </form>
      <p className="muted small" style={{ marginTop: 16 }}>
        {mode === "login" ? (
          <>
            Need an account? <Link href="/signup">Sign up</Link>
          </>
        ) : (
          <>
            Already registered? <Link href="/login">Log in</Link>
          </>
        )}
      </p>
    </div>
  );
}
