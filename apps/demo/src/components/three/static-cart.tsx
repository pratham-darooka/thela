/** Flat illustration of the Thela cart. It is the no-WebGL, reduced-motion, and loading fallback. */
export function StaticCart({ className, glowId = "thela-cart-glow" }: { className?: string; glowId?: string }) {
  const heights = [80, 115, 150, 185, 220];
  const centers = [124, 192, 260, 328, 396];
  const baseline = 410;
  return (
    <svg viewBox="0 0 520 560" aria-hidden="true" focusable="false" className={className}>
      <defs>
        <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFB43A" stopOpacity="0.3" />
          <stop offset="55%" stopColor="#D58C3D" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#D58C3D" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${glowId}-bar`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFC766" />
          <stop offset="100%" stopColor="#E89A2A" />
        </linearGradient>
      </defs>
      <circle cx="270" cy="250" r="230" fill={`url(#${glowId})`} />
      <ellipse cx="260" cy="538" rx="150" ry="12" fill="#000000" opacity="0.5" />
      <g fill={`url(#${glowId}-bar)`}>
        {heights.map((height, index) => (
          <rect
            key={index}
            x={(centers[index] ?? 260) - 18}
            y={baseline - height}
            width="36"
            height={height}
            rx="18"
          />
        ))}
      </g>
      <rect x="78" y="414" width="364" height="26" rx="13" fill="#F6F3EC" />
      <circle cx="160" cy="486" r="38" fill="none" stroke="#F6F3EC" strokeWidth="18" />
      <circle cx="360" cy="486" r="38" fill="none" stroke="#F6F3EC" strokeWidth="18" />
    </svg>
  );
}
