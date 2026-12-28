import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[6px] font-sans font-medium leading-none tracking-[-0.005em] transition-[background-color,border-color,color,transform,opacity] duration-200 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)] disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40 active:scale-[0.99] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        ivory: "bg-ivory text-walnut hover:bg-white",
        outlineIvory: "border border-ivory-line-strong bg-transparent text-ivory hover:border-ivory hover:bg-white/[0.06]",
        ghostIvory: "bg-transparent text-ivory-muted hover:bg-white/[0.06] hover:text-ivory",
        ink: "bg-espresso text-ivory hover:bg-espresso-hover",
        outlineInk: "border border-ink-line-strong bg-transparent text-espresso hover:border-espresso hover:bg-espresso/[0.05]",
        ghostInk: "bg-transparent text-ink-muted hover:bg-espresso/[0.06] hover:text-espresso",
      },
      size: {
        xs: "h-8 gap-1.5 px-3 text-[12px]",
        sm: "h-10 px-4 text-[13px]",
        md: "h-11 px-5 text-[14px]",
        lg: "h-12 px-6 text-[15px]",
        icon: "size-11 p-0",
        iconSm: "size-9 p-0",
      },
    },
    defaultVariants: { variant: "ink", size: "md" },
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
