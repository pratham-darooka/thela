"use client";

import { useId, useRef, useState, type DragEvent, type FormEvent } from "react";
import { Check, ChevronDown, FileText, Sparkles, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { FieldShell, TextArea, TextInput } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { readApiError, type MenuImportJson } from "@/lib/turn-json";
import { cn } from "@/lib/utils";

type ImportMenuDialogProps = {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  canUseAi: boolean;
  onImported: (result: MenuImportJson) => Promise<void> | void;
};

const CURRENCIES = [
  { value: "INR", label: "INR · Indian Rupee" },
  { value: "USD", label: "USD · US Dollar" },
  { value: "EUR", label: "EUR · Euro" },
  { value: "GBP", label: "GBP · British Pound" },
  { value: "AED", label: "AED · UAE Dirham" },
  { value: "SGD", label: "SGD · Singapore Dollar" },
];

const AI_ACCEPT =
  ".pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.json,application/pdf,image/png,image/jpeg,image/webp,text/plain,text/markdown,application/json";
const JSON_ACCEPT = ".json,application/json";
const MAX_FILE_BYTES = 20 * 1024 * 1024;

const PLACEHOLDER = `Paste the menu here. For example:

Starters
Paneer Tikka · Half ₹250 · Full ₹450
Masala Fries ₹180

Drinks
Masala Chai ₹120
Sweet Lassi ₹90`;

function isJsonFile(file: File | null): boolean {
  if (!file) return false;
  return file.name.toLowerCase().endsWith(".json") || file.type === "application/json";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function Note({
  tone,
  title,
  children,
  onDismiss,
}: {
  tone: "info" | "error";
  title: string;
  children: string;
  onDismiss?: () => void;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-xl border px-4 py-3",
        tone === "error"
          ? "border-danger-line bg-danger-bg text-danger"
          : "border-marigold/30 bg-marigold/[0.06] text-fg",
      )}
    >
      <span
        aria-hidden="true"
        className={cn("mt-0.5 size-2 shrink-0 rounded-full", tone === "error" ? "bg-danger" : "bg-marigold")}
      />
      <div className="min-w-0 flex-1">
        <p className="font-mono text-[10.5px] font-bold tracking-[0.12em] uppercase">{title}</p>
        <p className={cn("mt-1 text-[13px] leading-relaxed", tone === "error" ? "text-danger" : "text-fg-muted")}>
          {children}
        </p>
      </div>
      {onDismiss ? (
        <button
          type="button"
          aria-label="Dismiss message"
          onClick={onDismiss}
          className="-mt-0.5 -mr-1 flex size-7 shrink-0 items-center justify-center rounded-full text-current/70 transition-colors hover:bg-white/[0.08] hover:text-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

/** Import any menu. AI reads text, PDFs, and photos into Thela format. Thela JSON skips AI. */
export function ImportMenuDialog({ isOpen, onOpenChange, canUseAi, onImported }: ImportMenuDialogProps) {
  const formId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [outlet, setOutlet] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);

  function resetForm(): void {
    setFile(null);
    setDragging(false);
    setText("");
    setName("");
    setCurrency("INR");
    setOutlet("");
    setSourceUrl("");
    setNotes("");
    setError(null);
    setDetailsOpen(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleDialogOpenChange(open: boolean): void {
    if (submitting) return;
    if (!open) resetForm();
    onOpenChange(open);
  }

  function chooseFile(next: File | null): void {
    setError(null);
    if (next && next.size > MAX_FILE_BYTES) {
      setError("That file is larger than 20 MB. Use a smaller file.");
      return;
    }
    setFile(next);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    setDragging(false);
    if (submitting) return;
    const dropped = event.dataTransfer.files?.[0] ?? null;
    chooseFile(dropped);
  }

  const jsonFile = isJsonFile(file);
  const needsAi = canUseAi && !jsonFile;
  const submitLabel = submitting
    ? needsAi
      ? "Reading menu…"
      : "Validating menu…"
    : needsAi
      ? "Read menu with AI"
      : "Validate and import";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    if (!file && (!canUseAi || text.trim() === "")) {
      setError(
        canUseAi ? "Add a menu file or paste the menu text first." : "Upload a Thela .json menu to import it.",
      );
      return;
    }

    const form = new FormData();
    if (file) {
      form.append("file", file);
    } else {
      form.append("text", text);
    }
    if (needsAi) {
      if (name.trim() !== "") form.append("name", name.trim());
      if (currency !== "") form.append("currency", currency);
      if (outlet.trim() !== "") form.append("outlet", outlet.trim());
      if (sourceUrl.trim() !== "") form.append("sourceUrl", sourceUrl.trim());
      if (notes.trim() !== "") form.append("notes", notes.trim());
    }

    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/menus/import", { method: "POST", body: form });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setError(readApiError(data));
        return;
      }
      await onImported(data as MenuImportJson);
      resetForm();
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const accept = canUseAi ? AI_ACCEPT : JSON_ACCEPT;

  return (
    <Dialog open={isOpen} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        title="Import a menu"
        kicker="// Any menu"
        description="Bring any restaurant menu. AI reads items, prices, sizes, and add-ons into Thela format, then checks every price before the menu goes live."
        className="max-w-[680px]"
      >
        <form id={formId} onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col" noValidate>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5 sm:px-7">
            {!canUseAi ? (
              <Note tone="info" title="AI menu reading is off">
                Upload a Thela .json menu now. To read PDF, photo, or text menus, add LLM_API_KEY, LLM_BASE_URL, and
                LLM_MODEL to apps/demo/.env.local and restart.
              </Note>
            ) : null}

            {error ? (
              <Note tone="error" title="Couldn’t import that menu" onDismiss={() => setError(null)}>
                {error}
              </Note>
            ) : null}

            <FieldShell label="Menu file" htmlFor="menu-file" hint={canUseAi ? "PDF, PNG, JPEG, WebP, .txt, .md, or Thela .json · up to 20 MB" : "Thela JSON only · up to 20 MB"}>
              <input
                ref={fileInputRef}
                id="menu-file"
                type="file"
                accept={accept}
                disabled={submitting}
                className="sr-only"
                onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
              />
              {file ? (
                <div className="flex items-center gap-3 rounded-2xl border border-line bg-white/[0.04] px-4 py-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-marigold/15 text-accent">
                    <FileText aria-hidden="true" className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-[12px] font-bold tracking-[0.03em] text-fg">{file.name}</p>
                    <p className="mt-0.5 font-mono text-[10px] tracking-[0.06em] text-fg-subtle uppercase">
                      {formatBytes(file.size)} · {jsonFile ? "Thela JSON · checked locally" : canUseAi ? "AI reads this file" : "JSON only"}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    disabled={submitting}
                    onClick={() => chooseFile(null)}
                    className="flex size-9 shrink-0 items-center justify-center rounded-full border border-line text-fg-muted transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:opacity-40"
                  >
                    <X aria-hidden="true" className="size-4" />
                  </button>
                </div>
              ) : (
                <label
                  htmlFor="menu-file"
                  onDragOver={(event) => {
                    event.preventDefault();
                    if (!submitting) setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={handleDrop}
                  className={cn(
                    "flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-5 py-7 text-center transition-colors",
                    dragging
                      ? "border-marigold bg-marigold/[0.08]"
                      : "border-line-strong bg-white/[0.02] hover:border-fg/45 hover:bg-white/[0.04]",
                    submitting && "pointer-events-none opacity-50",
                  )}
                >
                  <span className="flex size-11 items-center justify-center rounded-full border border-line bg-surface text-accent">
                    <Upload aria-hidden="true" className="size-4" />
                  </span>
                  <span className="mt-3 font-mono text-[11px] font-bold tracking-[0.12em] text-fg uppercase">
                    Drop a menu here or choose a file
                  </span>
                  <span className="mt-1 text-[12.5px] text-fg-muted">
                    {canUseAi ? "Text, PDF, photo, or Thela .json" : "Thela .json only. AI reading is off."}
                  </span>
                </label>
              )}
            </FieldShell>

            {file && canUseAi ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[12.5px] leading-relaxed text-fg-muted">
                  {jsonFile
                    ? "Thela JSON is checked locally. No AI call is made."
                    : "AI reads the file and checks names, prices, and customisations before import."}
                </p>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => chooseFile(null)}
                  className="rounded-sm font-mono text-[10px] font-bold tracking-[0.12em] text-accent uppercase underline decoration-accent/40 underline-offset-4 transition-colors hover:decoration-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:opacity-40"
                >
                  Paste text instead
                </button>
              </div>
            ) : null}

            {canUseAi && !file ? (
              <>
                <div className="flex items-center gap-3" aria-hidden="true">
                  <span className="h-px flex-1 bg-line" />
                  <span className="eyebrow text-fg-subtle">Or paste the menu</span>
                  <span className="h-px flex-1 bg-line" />
                </div>

                <FieldShell label="Menu text" htmlFor="menu-text">
                  <TextArea
                    id="menu-text"
                    value={text}
                    onChange={(event) => {
                      setText(event.target.value);
                      setError(null);
                    }}
                    placeholder={PLACEHOLDER}
                    rows={6}
                    disabled={submitting}
                    spellCheck={false}
                    maxLength={80_000}
                    className="min-h-[150px]"
                  />
                </FieldShell>

                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_220px]">
                  <FieldShell label="Menu name" htmlFor="menu-name" optional>
                    <TextInput
                      id="menu-name"
                      name="name"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="Use the name on the menu"
                      disabled={submitting}
                    />
                  </FieldShell>
                  <Select
                    id="menu-currency"
                    label="Currency"
                    options={CURRENCIES}
                    value={currency}
                    onChange={(event) => setCurrency(event.target.value)}
                    disabled={submitting}
                  />
                </div>

                <Collapsible open={detailsOpen} onOpenChange={setDetailsOpen} className="rounded-xl border border-line">
                  <CollapsibleTrigger className="group flex w-full items-center justify-between gap-3 px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">
                    <span className="font-mono text-[10.5px] font-bold tracking-[0.12em] text-fg-muted uppercase transition-colors group-hover:text-fg">
                      Source details and AI notes (optional)
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        "size-4 shrink-0 text-fg-subtle transition-transform duration-300 ease-[var(--ease-out)]",
                        detailsOpen && "rotate-180",
                      )}
                    />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="flex flex-col gap-4 border-t border-line px-4 pt-4 pb-4">
                      <div className="grid gap-4 sm:grid-cols-2">
                        <FieldShell label="Outlet" htmlFor="menu-outlet">
                          <TextInput
                            id="menu-outlet"
                            name="outlet"
                            value={outlet}
                            onChange={(event) => setOutlet(event.target.value)}
                            placeholder="Powai, Mumbai"
                            disabled={submitting}
                          />
                        </FieldShell>
                        <FieldShell label="Source link" htmlFor="menu-source-url">
                          <TextInput
                            id="menu-source-url"
                            name="sourceUrl"
                            type="url"
                            value={sourceUrl}
                            onChange={(event) => setSourceUrl(event.target.value)}
                            placeholder="https://…"
                            disabled={submitting}
                          />
                        </FieldShell>
                      </div>
                      <FieldShell label="Notes for the AI" htmlFor="menu-notes">
                        <TextInput
                          id="menu-notes"
                          name="notes"
                          value={notes}
                          onChange={(event) => setNotes(event.target.value)}
                          placeholder="Prices include tax; sizes are Half and Full"
                          disabled={submitting}
                        />
                      </FieldShell>
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              </>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-col gap-3 border-t border-line bg-surface px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
            <p className="max-w-[300px] font-mono text-[10px] leading-relaxed tracking-[0.03em] text-fg-subtle">
              Imported menus are saved to data/menus when the server can write to disk, and stay available for this
              session.
            </p>
            <div className="flex shrink-0 items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="md"
                onClick={() => handleDialogOpenChange(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="md" loading={submitting} disabled={submitting}>
                {!submitting ? (
                  needsAi ? (
                    <Sparkles aria-hidden="true" className="size-4" />
                  ) : (
                    <Check aria-hidden="true" className="size-4" />
                  )
                ) : null}
                {submitLabel}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
