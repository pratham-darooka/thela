import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

const STROKE = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export function CheckIcon(props: IconProps) {
  return (
    <svg {...STROKE} {...props}>
      <path d="m5 12.5 4.2 4.2L19 7" />
    </svg>
  );
}

export function BookOpenIcon(props: IconProps) {
  return (
    <svg {...STROKE} {...props}>
      <path d="M12 6.6C10.4 5.2 8.3 4.6 4.8 4.6v12.2c3.5 0 5.6.6 7.2 1.9 1.6-1.3 3.7-1.9 7.2-1.9V4.6c-3.5 0-5.6.6-7.2 2Z" />
      <path d="M12 6.6V19" />
    </svg>
  );
}

export function SparklesIcon(props: IconProps) {
  return (
    <svg {...STROKE} {...props}>
      <path d="M11 3.5 12.7 8l4.5 1.7-4.5 1.7L11 16l-1.7-4.6L4.8 9.7 9.3 8 11 3.5Z" />
      <path d="M18.5 14.5l.9 2.2 2.1.8-2.1.8-.9 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" />
    </svg>
  );
}

export function ReceiptIcon(props: IconProps) {
  return (
    <svg {...STROKE} {...props}>
      <path d="M6 3.5h12v17l-2.4-1.4-2.4 1.4-2.4-1.4L8.4 20.5 6 19.1V3.5Z" />
      <path d="M9.2 8h5.6M9.2 11.8h5.6M9.2 15.6h3.2" />
    </svg>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <svg {...STROKE} {...props}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function PencilIcon(props: IconProps) {
  return (
    <svg {...STROKE} {...props}>
      <path d="M4.5 19.5 5.4 15l9.8-9.8a2.1 2.1 0 0 1 3 3L8.4 18l-3.9 1.5Z" />
      <path d="M13.6 6.8l3 3" />
    </svg>
  );
}

export function GithubIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M12 2C6.5 2 2 6.6 2 12.2c0 4.5 2.9 8.3 6.8 9.7.5.1.7-.2.7-.5v-1.9c-2.8.6-3.4-1.2-3.4-1.2-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.6 2.4 1.1 3 .9.1-.7.4-1.1.6-1.4-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.4 9.4 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9v2.8c0 .3.2.6.7.5A10.2 10.2 0 0 0 22 12.2C22 6.6 17.5 2 12 2Z" />
    </svg>
  );
}

export function SoundBarsIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <rect x="3" y="10" width="2.6" height="8" rx="1.3" />
      <rect x="7.4" y="7" width="2.6" height="11" rx="1.3" opacity="0.85" />
      <rect x="11.8" y="4" width="2.6" height="14" rx="1.3" />
      <rect x="16.2" y="8" width="2.6" height="10" rx="1.3" opacity="0.85" />
      <rect x="20.4" y="11" width="1.8" height="7" rx="0.9" opacity="0.7" />
    </svg>
  );
}
