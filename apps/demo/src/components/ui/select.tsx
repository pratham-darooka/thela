import { ChevronDown } from "lucide-react";
import type { SelectHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type SelectOption = { value: string; label: string };

type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> & {
  options: SelectOption[];
  label: string;
  hideLabel?: boolean;
};

/** Native select with the Night Counter shell. Native keeps mobile pickers and keyboard behavior. */
export function Select({ options, label, hideLabel = false, className, id, ...props }: SelectProps) {
  return (
    <div className={cn("relative", className)}>
      <label
        htmlFor={id}
        className={hideLabel ? "sr-only" : "eyebrow mb-2 block text-fg-muted"}
      >
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          className="h-10 w-full cursor-pointer appearance-none truncate rounded-full border border-line bg-white/[0.04] pr-9 pl-4 font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-fg outline-none transition-colors hover:border-line-strong focus:border-marigold/80 disabled:cursor-not-allowed disabled:opacity-50"
          {...props}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value} className="bg-[#111111] text-white">
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3.5 size-3.5 -translate-y-1/2 text-fg-subtle"
        />
      </div>
    </div>
  );
}
