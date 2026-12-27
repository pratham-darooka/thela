import { cn } from "@/lib/utils";

/**
 * Thela brand mark: a rising marigold soundwave canopy over an off-white street-cart base.
 * The same shapes live in brand/logo.svg, brand/wordmark.svg, brand/og.svg, and app/icon.svg.
 */
export function ThelaMark({
  size = 36,
  framed = true,
  className,
}: {
  size?: number;
  framed?: boolean;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      aria-hidden="true"
      focusable="false"
      className={cn("shrink-0", className)}
    >
      {framed ? (
        <>
          <rect width="512" height="512" rx="112" fill="#070707" />
          <rect x="1" y="1" width="510" height="510" rx="111" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="2" />
        </>
      ) : null}
      <g fill="#FFB43A">
        <rect x="134" y="198" width="36" height="70" rx="18" />
        <rect x="186" y="164" width="36" height="104" rx="18" />
        <rect x="238" y="128" width="36" height="140" rx="18" />
        <rect x="290" y="98" width="36" height="170" rx="18" />
        <rect x="342" y="66" width="36" height="202" rx="18" />
      </g>
      <rect x="104" y="286" width="304" height="28" rx="14" fill="#F6F3EC" />
      <circle cx="188" cy="400" r="30" fill="none" stroke="#F6F3EC" strokeWidth="16" />
      <circle cx="324" cy="400" r="30" fill="none" stroke="#F6F3EC" strokeWidth="16" />
    </svg>
  );
}

/** The five-bar canopy on its own. It doubles as the voice meter inside the kiosk. */
export function CanopyGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 248 214" aria-hidden="true" focusable="false" className={className}>
      <g fill="currentColor">
        <rect x="0" y="144" width="36" height="70" rx="18" />
        <rect x="52" y="110" width="36" height="104" rx="18" />
        <rect x="104" y="74" width="36" height="140" rx="18" />
        <rect x="156" y="44" width="36" height="170" rx="18" />
        <rect x="208" y="12" width="36" height="202" rx="18" />
      </g>
    </svg>
  );
}

export function ThelaWordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-display text-[1.35rem] leading-none font-bold tracking-[-0.04em] uppercase", className)}>
      Thela
    </span>
  );
}
