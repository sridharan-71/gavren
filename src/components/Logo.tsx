/** GAVREN mark: a "G" whose crossbar is the promise line, on an indigo tile. */
export function LogoMark({ size = 36, className = "" }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} role="img" aria-label="GAVREN">
      <defs>
        <linearGradient id="gavren-tile" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5b56f0" />
          <stop offset="1" stopColor="#3730a3" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#gavren-tile)" />
      <path d="M45 20.5 A15.5 15.5 0 1 0 47.5 32" fill="none" stroke="#fff" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M47.5 32 H34" fill="none" stroke="#9fe3c1" strokeWidth="5.5" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <LogoMark size={small ? 32 : 38} />
      {!small && (
        <div className="leading-tight">
          <div className="text-[17px] font-semibold tracking-tight text-ink">GAVREN</div>
          <div className="text-[12px] text-muted">Craft operations</div>
        </div>
      )}
    </div>
  );
}
