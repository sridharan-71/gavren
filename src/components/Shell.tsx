"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ClipboardCheck, ClipboardList, FlaskConical, Gauge, History, LogOut, PanelLeftClose, PanelLeftOpen, Package, ShieldCheck, SlidersHorizontal, Users } from "lucide-react";
import type { Me } from "@/contracts";

const NAV = [
  { href: "/", label: "Home", short: "Home", Icon: Gauge },
  { href: "/orders", label: "Orders", short: "Orders", Icon: Package },
  { href: "/log", label: "Daily production", short: "Log", Icon: ClipboardList },
  { href: "/inspect", label: "Quality checks", short: "Quality", Icon: ClipboardCheck },
  { href: "/setup", label: "Setup", short: "Setup", Icon: SlidersHorizontal },
  { href: "/reliability", label: "Track record", short: "Record", Icon: ShieldCheck },
];
const MORE = [
  { href: "/hubs", label: "Hubs & WhatsApp", Icon: Users },
  { href: "/promises", label: "All promises", Icon: History },
];

/** Pages shown without the staff navigation. */
const BARE = (p: string) => p === "/login" || p === "/b" || p.startsWith("/b/");
const isOn = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));

function Logo({ small = false }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-[13px] font-bold text-white">G</div>
      {!small && (
        <div className="leading-tight">
          <div className="text-[15px] font-semibold tracking-wide text-white">GAVREN</div>
          <div className="text-[11px] text-gray-400">Promise · Inspect · Prove</div>
        </div>
      )}
    </div>
  );
}

async function signOut() {
  try { await fetch("/api/auth/logout", { method: "POST" }); } finally { window.location.href = "/login"; }
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname() ?? "/";
  const bare = BARE(path);
  const [collapsed, setCollapsed] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => { try { setCollapsed(localStorage.getItem("gavren.sidebar") === "1"); } catch { /* ignore */ } }, []);
  useEffect(() => {
    if (bare) return;
    fetch("/api/auth/me", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => setMe(j?.data ?? null)).catch(() => {});
  }, [bare]);
  const toggle = () => setCollapsed((c) => { try { localStorage.setItem("gavren.sidebar", c ? "0" : "1"); } catch { /* ignore */ } return !c; });

  if (bare) return <main className="min-h-screen px-4 py-8 sm:px-6">{children}</main>;

  const link = ({ href, label, Icon }: { href: string; label: string; Icon: typeof Gauge }) => {
    const on = isOn(path, href);
    return (
      <Link key={href} href={href} title={collapsed ? label : undefined} aria-current={on ? "page" : undefined}
        className={`group flex h-10 items-center gap-3 rounded-lg px-3 text-sm transition-colors ${on ? "bg-side-2 font-medium text-white" : "text-gray-400 hover:bg-side-2/60 hover:text-gray-100"} ${collapsed ? "justify-center px-0" : ""}`}>
        <Icon className={`h-[18px] w-[18px] shrink-0 ${on ? "text-accent" : ""}`} aria-hidden />
        {!collapsed && <span>{label}</span>}
        {on && !collapsed && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-accent" />}
      </Link>
    );
  };

  return (
    <div className="min-h-screen lg:flex">
      <aside className={`sticky top-0 hidden h-screen shrink-0 flex-col bg-side px-3 py-4 transition-[width] duration-200 lg:flex ${collapsed ? "w-[72px]" : "w-[244px]"}`}>
        <div className={`mb-6 flex items-center ${collapsed ? "justify-center" : "justify-between px-1.5"}`}><Link href="/" aria-label="Home"><Logo small={collapsed} /></Link></div>
        <nav className="flex flex-col gap-1" aria-label="Main">{NAV.map(link)}</nav>
        <div className={`mb-1 mt-5 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500 ${collapsed ? "sr-only" : ""}`}>More</div>
        <nav className="flex flex-col gap-1" aria-label="More">{MORE.map(link)}</nav>
        <div className="mt-auto space-y-2">
          {!collapsed ? (
            <div className="rounded-lg border border-white/10 bg-white/5 p-3 text-[12px] leading-snug text-gray-300">
              {me && <div className="mb-1 truncate font-medium text-white" title={me.enterpriseName}>{me.enterpriseName}</div>}
              {(!me || me.synthetic) && <><div className="mb-1 flex items-center gap-1.5 font-semibold text-violet-300"><FlaskConical className="h-3.5 w-3.5" aria-hidden />Synthetic demo data</div>Not Kottravai data.</>}
              {me && !me.demo && <div className="mt-1.5 truncate text-gray-400">{me.email}</div>}
              {me?.demo && <div className="mt-1.5 text-gray-400">Public demo: no sign-in, anyone with the link can try it.</div>}
            </div>
          ) : (
            <div className="flex justify-center" title="Synthetic demo data"><FlaskConical className="h-4 w-4 text-violet-300" aria-label="Synthetic demo data" /></div>
          )}
          {me && !me.demo && <button onClick={signOut} title="Sign out" className={`flex h-10 w-full items-center gap-2.5 rounded-lg px-3 text-[13px] text-gray-400 hover:bg-side-2/60 hover:text-gray-100 ${collapsed ? "justify-center px-0" : ""}`}>
            <LogOut className="h-4 w-4" aria-hidden />{!collapsed && "Sign out"}
          </button>}
          <button onClick={toggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-[13px] text-gray-500 hover:bg-side-2/60 hover:text-gray-200 ${collapsed ? "justify-center px-0" : ""}`}>
            {collapsed ? <PanelLeftOpen className="h-4 w-4" aria-hidden /> : <><PanelLeftClose className="h-4 w-4" aria-hidden />Collapse</>}
          </button>
          {!collapsed && <div className="px-3 text-[11px] text-gray-600">v1.2 · ISAII INNOVEX 2026</div>}
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center justify-between bg-side px-4 lg:hidden">
        <Link href="/" aria-label="Home"><Logo /></Link>
        <div className="flex items-center gap-1">
          {MORE.map(({ href, label, Icon }) => (
            <Link key={href} href={href} aria-label={label} className={`flex h-10 w-10 items-center justify-center rounded-lg hover:bg-side-2 ${isOn(path, href) ? "text-white" : "text-gray-400"}`}><Icon className="h-4 w-4" /></Link>
          ))}
          {me && !me.demo && <button onClick={signOut} aria-label="Sign out" className="flex h-10 w-10 items-center justify-center rounded-lg text-gray-400 hover:bg-side-2"><LogOut className="h-4 w-4" /></button>}
        </div>
      </header>

      <main className="min-w-0 flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-12 lg:pt-7">
        <div className="mx-auto max-w-[1240px]">{children}</div>
      </main>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        {NAV.map(({ href, short, Icon }) => {
          const on = isOn(path, href);
          return (
            <Link key={href} href={href} aria-current={on ? "page" : undefined} className={`flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium ${on ? "text-accent" : "text-muted"}`}>
              <Icon className="h-5 w-5" aria-hidden />{short}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
