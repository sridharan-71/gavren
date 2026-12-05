"use client";
// Gavren design system. Small, plain components; Tailwind classes only.
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, ChevronRight, Info, Loader2, XCircle, FlaskConical } from "lucide-react";
import type { DataClass } from "@/engine/types";

/* ---------- layout ---------- */

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[22px] font-semibold tracking-tight text-ink sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, subtitle, actions, children, className = "", pad = true }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`rounded-2xl border border-line bg-card ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 pb-1">
          <div className="min-w-0">
            {title && <h2 className="text-[16px] font-semibold text-ink">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={pad ? "p-5" : title || actions ? "mt-4 border-t border-line-soft" : ""}>{children}</div>
    </section>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-subtle">{children}</div>;
}

/* ---------- controls ---------- */

type BtnKind = "primary" | "secondary" | "ghost" | "danger";
const BTN: Record<BtnKind, string> = {
  primary: "bg-accent text-white hover:bg-accent-600 active:bg-accent-600 shadow-sm",
  secondary: "border border-line bg-white text-ink hover:bg-bg active:bg-line-soft",
  ghost: "text-muted hover:bg-line-soft hover:text-ink",
  danger: "border border-bad/30 bg-white text-bad hover:bg-bad-50",
};
export function Btn({ children, onClick, kind = "primary", size = "md", disabled, type = "button", className = "", title }: { children: ReactNode; onClick?: () => void; kind?: BtnKind; size?: "sm" | "md"; disabled?: boolean; type?: "button" | "submit"; className?: string; title?: string }) {
  const s = size === "sm" ? "h-8 px-2.5 text-[13px] gap-1.5" : "h-10 px-3.5 text-sm gap-2";
  return (
    <button type={type} title={title} disabled={disabled} onClick={onClick}
      className={`inline-flex items-center justify-center rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${s} ${BTN[kind]} ${className}`}>
      {children}
    </button>
  );
}

const inputBase = "rounded-lg border border-line bg-white px-2.5 text-sm text-ink placeholder:text-subtle transition-colors hover:border-gray-300 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15";

export function NumInput({ value, onChange, step = 1, min, max, className = "", ariaLabel, invalid }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; className?: string; ariaLabel?: string; invalid?: boolean }) {
  return (
    <input type="number" inputMode="decimal" aria-label={ariaLabel} aria-invalid={invalid || undefined} value={Number.isFinite(value) ? value : ""} step={step} min={min} max={max}
      onChange={(e) => { const v = parseFloat(e.target.value); if (!Number.isNaN(v)) onChange(v); }}
      className={`num h-9 w-20 ${inputBase} ${invalid ? "border-bad focus:border-bad focus:ring-bad/15" : ""} ${className}`} />
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`h-9 w-full ${inputBase} ${props.className ?? ""}`} />;
}

export function Field({ label, hint, children, className = "" }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 flex items-center gap-1 text-[13px] font-medium text-ink">{label}{hint}</span>
      {children}
    </label>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange, ariaLabel }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; ariaLabel: string }) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex rounded-lg border border-line bg-bg p-0.5">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={String(o.value)} role="radio" aria-checked={on} onClick={() => onChange(o.value)}
            className={`h-8 min-w-14 rounded-md px-3 text-[13px] font-medium transition-colors ${on ? "bg-white text-ink shadow-sm ring-1 ring-line" : "text-muted hover:text-ink"}`}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- feedback ---------- */

type Tone = "ok" | "warn" | "bad" | "info" | "neutral" | "accent";
const BADGE: Record<Tone, string> = {
  ok: "bg-ok-50 text-ok ring-ok/20",
  warn: "bg-warn-50 text-warn ring-warn/20",
  bad: "bg-bad-50 text-bad ring-bad/20",
  info: "bg-info-50 text-info ring-info/20",
  accent: "bg-accent-50 text-accent ring-accent/20",
  neutral: "bg-line-soft text-muted ring-line",
};
export function Badge({ tone = "neutral", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${BADGE[tone]} ${className}`}>{children}</span>;
}

const CLS_TONE: Record<DataClass, Tone> = { REPORTED: "ok", PUBLIC_REFERENCE: "accent", ASSUMED: "warn", OBSERVED: "info" };
export const CLS_LABEL: Record<DataClass, string> = { REPORTED: "Reported", PUBLIC_REFERENCE: "Public ref", ASSUMED: "Assumed", OBSERVED: "Observed" };
export function ClassBadge({ cls }: { cls: DataClass }) {
  return <Badge tone={CLS_TONE[cls]}>{CLS_LABEL[cls]}</Badge>;
}

const ALERT: Record<"error" | "warn" | "info" | "ok", { cls: string; Icon: typeof Info }> = {
  error: { cls: "border-bad/25 bg-bad-50 text-bad", Icon: XCircle },
  warn: { cls: "border-warn/25 bg-warn-50 text-warn", Icon: AlertTriangle },
  info: { cls: "border-accent/20 bg-accent-50 text-accent-600", Icon: Info },
  ok: { cls: "border-ok/25 bg-ok-50 text-ok", Icon: CheckCircle2 },
};
export function Alert({ tone = "error", title, items, children }: { tone?: "error" | "warn" | "info" | "ok"; title: string; items?: string[]; children?: ReactNode }) {
  if (items && !items.length) return null;
  const { cls, Icon } = ALERT[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex gap-3 rounded-xl border px-4 py-3 text-sm ${cls}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0">
        <div className="font-semibold">{title}</div>
        {items && <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[13px]">{items.slice(0, 8).map((x) => <li key={x}>{x}</li>)}</ul>}
        {items && items.length > 8 && <div className="mt-1 text-xs">…and {items.length - 8} more</div>}
        {children && <div className="mt-1 text-[13px]">{children}</div>}
      </div>
    </div>
  );
}
/** Kept for older call sites: same as Alert with a list. */
export function ErrorBox({ title, items, tone = "error" }: { title: string; items: string[]; tone?: "error" | "warn" }) {
  return <Alert tone={tone} title={title} items={items} />;
}

export function Tip({ children, text, className = "" }: { children: ReactNode; text: ReactNode; className?: string }) {
  return (
    <span className={`tip inline-flex ${className}`} tabIndex={0}>
      {children}
      <span role="tooltip" className="tip-body">{text}</span>
    </span>
  );
}
export function InfoTip({ text }: { text: ReactNode }) {
  return (
    <Tip text={text}>
      <Info className="h-3.5 w-3.5 cursor-help text-subtle hover:text-muted" aria-label="More information" />
    </Tip>
  );
}

export function Spinner({ on, label = "Updating" }: { on: boolean; label?: string }) {
  if (!on) return null;
  return <span className="inline-flex items-center gap-1.5 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />{label}</span>;
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-line-soft ${className}`} />;
}

export function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-line-soft text-muted">{icon}</div>
      <div className="text-[15px] font-semibold text-ink">{title}</div>
      <p className="mt-1 max-w-sm text-sm text-muted">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Disclosure({ title, subtitle, children, defaultOpen = false, onToggle }: { title: ReactNode; subtitle?: ReactNode; children: ReactNode; defaultOpen?: boolean; onToggle?: (open: boolean) => void }) {
  return (
    <details open={defaultOpen} onToggle={(e) => onToggle?.((e.target as HTMLDetailsElement).open)} className="group rounded-xl border border-line bg-card shadow-[var(--shadow-card)]">
      <summary className="flex cursor-pointer items-center gap-3 rounded-xl px-5 py-4 hover:bg-bg/60">
        <ChevronRight className="chev h-4 w-4 shrink-0 text-muted transition-transform" aria-hidden />
        <div className="min-w-0">
          <div className="text-[15px] font-semibold text-ink">{title}</div>
          {subtitle && <div className="mt-0.5 text-[13px] text-muted">{subtitle}</div>}
        </div>
      </summary>
      <div className="border-t border-line-soft px-5 py-5">{children}</div>
    </details>
  );
}

/** Synthetic-data disclosure: always visible, calm, never hidden. */
export function SynthBanner() {
  return (
    <div className="flex items-center gap-2.5 rounded-lg border border-info/20 bg-info-50 px-3.5 py-2 text-[13px] text-info">
      <FlaskConical className="h-4 w-4 shrink-0" aria-hidden />
      <span><b className="font-semibold">Synthetic demo environment</b> — all figures are illustrative, not actual artisan or sponsor data.</span>
    </div>
  );
}

/* ---------- toasts ---------- */

interface ToastMsg { id: number; text: string; tone: "ok" | "info" }
const ToastCtx = createContext<(text: string, tone?: "ok" | "info") => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<ToastMsg[]>([]);
  const push = useCallback((text: string, tone: "ok" | "info" = "ok") => {
    const id = Date.now() + Math.random();
    setList((l) => [...l, { id, text, tone }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-20 right-4 z-50 flex flex-col gap-2 lg:bottom-6">
        {list.map((t) => (
          <div key={t.id} className="toast-in pointer-events-auto flex items-center gap-2 rounded-lg bg-ink px-3.5 py-2.5 text-sm text-white shadow-[var(--shadow-pop)]">
            {t.tone === "ok" ? <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden /> : <Info className="h-4 w-4 text-sky-300" aria-hidden />}
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);
