import type { InputHTMLAttributes, LabelHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type FieldShellProps = {
  label: string;
  htmlFor: string;
  hint?: string;
  optional?: boolean;
  children: ReactNode;
  className?: string;
};

/** Label, control, and hint stacked with the mono label voice. */
export function FieldShell({ label, htmlFor, hint, optional = false, children, className }: FieldShellProps) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <label htmlFor={htmlFor} className="eyebrow flex items-center justify-between gap-3 text-fg-muted">
        <span>{label}</span>
        {optional ? <span className="normal-case tracking-[0.08em] text-fg-subtle">optional</span> : null}
      </label>
      {children}
      {hint ? <p className="font-mono text-[11px] leading-relaxed text-fg-subtle">{hint}</p> : null}
    </div>
  );
}

export function TextInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-11 w-full rounded-full border border-line bg-white/[0.04] px-4 font-mono text-[13px] text-fg outline-none transition-colors placeholder:text-fg-subtle hover:border-line-strong focus:border-marigold/80 disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function TextArea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "w-full resize-y rounded-2xl border border-line bg-white/[0.04] px-4 py-3 font-mono text-[13px] leading-relaxed text-fg outline-none transition-colors placeholder:text-fg-subtle hover:border-line-strong focus:border-marigold/80 disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function FieldLabel({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("eyebrow text-fg-muted", className)} {...props} />;
}
