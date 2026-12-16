/**
 * Thela brand mark: a rising soundwave canopy over a street-cart base.
 * The same shapes live in brand/logo.svg, brand/wordmark.svg, and brand/og.svg.
 */
export function ThelaMark({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <rect width="512" height="512" rx="120" fill="#1B1613" />
      <g fill="#FF7A1A">
        <rect x="134" y="198" width="36" height="70" rx="18" />
        <rect x="186" y="164" width="36" height="104" rx="18" />
        <rect x="238" y="128" width="36" height="140" rx="18" />
        <rect x="290" y="98" width="36" height="170" rx="18" />
        <rect x="342" y="66" width="36" height="202" rx="18" />
      </g>
      <rect x="104" y="286" width="304" height="28" rx="14" fill="#F4EEE4" />
      <circle cx="188" cy="400" r="30" fill="none" stroke="#F4EEE4" strokeWidth="16" />
      <circle cx="324" cy="400" r="30" fill="none" stroke="#F4EEE4" strokeWidth="16" />
    </svg>
  );
}
