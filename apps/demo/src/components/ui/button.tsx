import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full font-mono font-bold uppercase leading-none tracking-[0.13em] transition-[background-color,border-color,color,transform,opacity] duration-200 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40 active:scale-[0.985] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-marigold text-on-marigold hover:bg-[#ffc35f]",
        secondary:
          "border border-line-strong bg-transparent text-fg hover:border-fg/60 hover:bg-white/[0.06]",
        ghost: "bg-transparent text-fg-muted hover:bg-white/[0.06] hover:text-fg",
        paper: "bg-ink text-paper hover:bg-[#242422]",
        paperGhost: "bg-transparent text-ink/70 hover:bg-ink/[0.06] hover:text-ink",
        paperOutline: "border border-ink/35 bg-transparent text-ink hover:border-ink hover:bg-ink/[0.05]",
      },
      size: {
        xs: "h-8 gap-1.5 px-3 text-[10px]",
        sm: "h-9 px-4 text-[10.5px]",
        md: "h-11 px-5 text-[11px]",
        lg: "h-12 px-6 text-xs",
        icon: "size-11 p-0",
        iconSm: "size-9 p-0",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    loading?: boolean;
  };

export function Button({ className, variant, size, asChild = false, loading = false, disabled, children, ...props }: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), className);
  if (asChild) {
    return (
      <Slot className={classes} {...props}>
        {children}
      </Slot>
    );
  }
  return (
    <button className={classes} disabled={disabled || loading} {...props}>
      {loading ? <LoaderCircle aria-hidden="true" className="spin-slow size-4" /> : null}
      {children}
    </button>
  );
}

export { buttonVariants };
