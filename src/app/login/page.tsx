"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { FlaskConical, LogIn } from "lucide-react";
import { api, ApiCallError } from "@/lib/api";
import { Alert, Btn, Field, TextInput } from "@/components/ui";

function LoginForm() {
  const sp = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const next = sp.get("next");
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      await api("/api/auth/login", { body: { email, password } });
      window.location.href = safeNext;
    } catch (x) {
      setErr(x instanceof ApiCallError ? (x.code === "VALIDATION" ? "Enter a valid email and password." : x.message) : "Sign-in failed.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Email"><TextInput type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-11" /></Field>
      <Field label="Password"><TextInput type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="h-11" /></Field>
      {err && <Alert title={err} />}
      <Btn type="submit" disabled={busy} className="h-11 w-full"><LogIn className="h-4 w-4" aria-hidden />{busy ? "Signing in…" : "Sign in"}</Btn>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="mx-auto mt-[8vh] max-w-sm">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-base font-bold text-white">G</div>
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">GAVREN</h1>
          <p className="text-sm text-muted">Promise · Inspect · Prove</p>
        </div>
      </div>
      <div className="rounded-xl border border-line bg-card p-6 shadow-[var(--shadow-card)]">
        <h2 className="mb-4 text-[15px] font-semibold text-ink">Staff sign-in</h2>
        <Suspense fallback={null}><LoginForm /></Suspense>
      </div>
      <p className="mt-4 flex items-start gap-2 text-xs text-muted"><FlaskConical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" aria-hidden />This demo holds synthetic data only. It is not Kottravai data.</p>
      {process.env.NODE_ENV !== "production" && <p className="mt-2 text-xs text-subtle">Local demo account: demo@gavren.local / gavren-demo (after running the seed).</p>}
    </div>
  );
}
