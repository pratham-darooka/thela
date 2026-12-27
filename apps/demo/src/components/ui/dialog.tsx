"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/lib/utils";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

type DialogContentProps = Omit<ComponentPropsWithoutRef<typeof DialogPrimitive.Content>, "title"> & {
  title: string;
  kicker?: string;
  description?: string;
  children: ReactNode;
};

/** Centered modal on the Night Counter surface. The header carries the title and close control. */
export function DialogContent({ title, kicker, description, className, children, ...props }: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="dialog-overlay fixed inset-0 z-50 bg-black/75 backdrop-blur-[3px]" />
      <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
        <DialogPrimitive.Content
          className={cn(
            "dialog-content pointer-events-auto relative flex max-h-[92dvh] w-full max-w-[660px] flex-col overflow-hidden rounded-[22px] border border-line bg-surface text-fg shadow-[0_40px_120px_rgba(0,0,0,0.65)] outline-none",
            className,
          )}
          {...props}
        >
          <header className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-5 sm:px-7">
            <div className="min-w-0">
              {kicker ? <p className="eyebrow text-accent">{kicker}</p> : null}
              <DialogPrimitive.Title className="display-xl mt-2 text-2xl text-fg sm:text-[30px]">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-2 max-w-[52ch] text-sm leading-relaxed text-fg-muted">
                  {description}
                </DialogPrimitive.Description>
              ) : (
                <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close
              aria-label="Close dialog"
              className="-mr-1 flex size-10 shrink-0 items-center justify-center rounded-full border border-line text-fg-muted transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <X aria-hidden="true" className="size-4" />
            </DialogPrimitive.Close>
          </header>
          {children}
        </DialogPrimitive.Content>
      </div>
    </DialogPrimitive.Portal>
  );
}
