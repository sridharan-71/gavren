"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ClipboardCheck, ClipboardList, FlaskConical, Gauge, History, LogOut, PanelLeftClose, PanelLeftOpen, Package, ShieldCheck, SlidersHorizontal, Users } from "lucide-react";
import type { Me } from "@/contracts";
import { Logo } from "@/components/Logo";

const NAV = [
  { href: "/", label: "Dashboard", short: "Home", Icon: Gauge },
  { href: "/orders", label: "Orders", short: "Orders", Icon: Package },
  { href: "/log", label: "Daily production", short: "Log", Icon: ClipboardList },
  { href: "/inspect", label: "Quality checks", short: "Quality", Icon: ClipboardCheck },
  { href: "/setup", label: "Setup", short: "Setup", Icon: SlidersHorizontal },
  { href: "/reliability", label: "Track record", short: "Record", Icon: ShieldCheck },
];
const GROUPS: { title: string; items: { href: string; label: string; Icon: typeof Gauge }[] }[] = [
  { title: "Main", items: [NAV[0], NAV[1], NAV[2], NAV[3]] },
  { title: "Insights", items: [NAV[5], { href: "/promises", label: "All promises", Icon: History }] },
  { title: "System", items: [{ href: "/hubs", label: "Hubs & WhatsApp", Icon: Users }, NAV[4]] },
];
const MORE = [
  { href: "/hubs", label: "Hubs & WhatsApp", Icon: Users },
  { href: "/promises", label: "All promises", Icon: History },
];

/** Pages shown without the staff navigation. */
const BARE = (p: string) => p === "/login" || p === "/b" || p.startsWith("/b/");
const isOn = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));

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
        className={`relative flex h-10 items-center gap-3 rounded-lg px-3 text-[14px] transition-colors ${on ? "bg-white font-medium text-ink shadow-[0_1px_3px_rgb(16_24_40/0.08)] ring-1 ring-line" : "text-muted hover:bg-white/70 hover:text-ink"} ${collapsed ? "justify-center px-0" : ""}`}>
        {on && <span className="absolute -left-3 top-2 h-6 w-1 rounded-r-full bg-accent" aria-hidden />}
        <Icon className={`h-[18px] w-[18px] shrink-0 ${on ? "text-accent" : ""}`} aria-hidden />
        {!collapsed && <span>{label}</span>}
      </Link>
    );
  };

  return (
    <div className="min-h-screen lg:flex">
      <aside className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-line bg-side-2 px-3 py-5 transition-[width] duration-200 lg:flex ${collapsed ? "w-[76px]" : "w-[256px]"}`}>
        <div className={`mb-6 flex items-center ${collapsed ? "justify-center" : "justify-between px-1.5"}`}>
          <Link href="/" aria-label="Dashboard"><Logo small={collapsed} /></Link>
          {!collapsed && <button onClick={toggle} aria-label="Collapse sidebar" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-white hover:text-ink"><PanelLeftClose className="h-4 w-4" aria-hidden /></button>}
        </div>
        {GROUPS.map((g) => (
          <div key={g.title} className="mb-4">
            <div className={`mb-1.5 px-3 text-[12px] font-medium text-subtle ${collapsed ? "sr-only" : ""}`}>{g.title}</div>
            <nav className="flex flex-col gap-1" aria-label={g.title}>{g.items.map(link)}</nav>
          </div>
        ))}
        <div className="mt-auto space-y-2">
          {!collapsed ? (
            <div className="rounded-xl bg-gradient-to-br from-accent to-[#3730a3] p-4 text-[12px] leading-snug text-indigo-100">
              {me && <div className="mb-1 truncate text-[13px] font-semibold text-white" title={me.enterpriseName}>{me.enterpriseName}</div>}
              {(!me || me.synthetic) && <div className="flex items-center gap-1.5 font-medium text-white"><FlaskConical className="h-3.5 w-3.5" aria-hidden />Synthetic demo data</div>}
              <div className="mt-1">{me?.demo ? "Public demo: no sign-in, anyone with the link can try it." : me ? me.email : "Not Kottravai data."}</div>
            </div>
          ) : (
            <div className="flex justify-center" title="Synthetic demo data"><FlaskConical className="h-4 w-4 text-accent" aria-label="Synthetic demo data" /></div>
          )}
          {me && !me.demo && <button onClick={signOut} title="Sign out" className={`flex h-10 w-full items-center gap-2.5 rounded-lg px-3 text-[13px] text-muted hover:bg-white hover:text-ink ${collapsed ? "justify-center px-0" : ""}`}>
            <LogOut className="h-4 w-4" aria-hidden />{!collapsed && "Sign out"}
          </button>}
          {collapsed && <button onClick={toggle} aria-label="Expand sidebar" className="flex h-9 w-full items-center justify-center rounded-lg text-muted hover:bg-white hover:text-ink"><PanelLeftOpen className="h-4 w-4" aria-hidden /></button>}
          {!collapsed && <div className="px-3 text-[11px] text-subtle">v1.3, ISAII INNOVEX 2026</div>}
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-white/95 px-4 backdrop-blur lg:hidden">
        <Link href="/" aria-label="Home"><Logo /></Link>
        <div className="flex items-center gap-1">
          {MORE.map(({ href, label, Icon }) => (
            <Link key={href} href={href} aria-label={label} className={`flex h-10 w-10 items-center justify-center rounded-lg hover:bg-side-2 ${isOn(path, href) ? "text-accent" : "text-muted"}`}><Icon className="h-4 w-4" /></Link>
          ))}
          {me && !me.demo && <button onClick={signOut} aria-label="Sign out" className="flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:bg-side-2"><LogOut className="h-4 w-4" /></button>}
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
