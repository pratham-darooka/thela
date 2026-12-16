"use client";

import { useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { FileInput } from "@astryxdesign/core/FileInput";
import { Icon } from "@astryxdesign/core/Icon";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { readApiError, type MenuImportJson } from "@/lib/turn-json";
import { CheckIcon, SparklesIcon } from "./icons";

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

/** Import any menu. AI reads text, PDFs, and photos into Thela format. Thela JSON skips AI. */
export function ImportMenuDialog({ isOpen, onOpenChange, canUseAi, onImported }: ImportMenuDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [outlet, setOutlet] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function resetForm(): void {
    setFile(null);
    setText("");
    setName("");
    setCurrency("INR");
    setOutlet("");
    setSourceUrl("");
    setNotes("");
    setError(null);
  }

  function handleDialogOpenChange(open: boolean): void {
    if (submitting) return;
    if (!open) resetForm();
    onOpenChange(open);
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

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={handleDialogOpenChange}
      purpose="form"
      width={640}
      maxHeight="88dvh"
      padding={0}
    >
      <div className="px-6 pt-6 sm:px-8 sm:pt-7">
        <DialogHeader
          title="Import a menu"
          subtitle="Bring any restaurant menu. AI reads items, prices, sizes, and add-ons into Thela format, then checks every price before the menu goes live."
          onOpenChange={handleDialogOpenChange}
        />
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5 px-6 py-5 sm:px-8 sm:py-6" noValidate>
        {!canUseAi ? (
          <Banner
            status="info"
            title="AI menu reading is off"
            description="Upload a Thela .json menu now. To read PDF, photo, or text menus, add LLM_API_KEY, LLM_BASE_URL, and LLM_MODEL to apps/demo/.env.local and restart."
          />
        ) : null}

        {error ? (
          <Banner
            status="error"
            title="Couldn’t import that menu"
            description={error}
            isDismissable
            onDismiss={() => setError(null)}
            dismissLabel="Dismiss error"
          />
        ) : null}

        {canUseAi ? (
          <FileInput
            label="Menu file"
            value={file}
            onChange={(files) => {
              const next = files instanceof File ? files : Array.isArray(files) ? (files[0] ?? null) : null;
              setFile(next);
              setError(null);
            }}
            accept={AI_ACCEPT}
            maxSize={MAX_FILE_BYTES}
            mode="dropzone"
            placeholder="Drop a menu here or choose a file"
            description="PDF, PNG, JPEG, WebP, .txt, .md, or Thela .json · up to 20 MB"
            isDisabled={submitting}
          />
        ) : (
          <FileInput
            label="Thela menu file"
            value={file}
            onChange={(files) => {
              const next = files instanceof File ? files : Array.isArray(files) ? (files[0] ?? null) : null;
              setFile(next);
              setError(null);
            }}
            accept={JSON_ACCEPT}
            maxSize={MAX_FILE_BYTES}
            mode="dropzone"
            placeholder="Drop a Thela .json menu here"
            description="Thela JSON only · up to 20 MB"
            isDisabled={submitting}
          />
        )}

        {canUseAi && !file ? (
          <>
            <div className="flex items-center gap-3" aria-hidden="true">
              <span className="h-px flex-1 bg-[var(--color-border)]" />
              <Text size="xsm" color="secondary" className="uppercase tracking-[0.14em]">
                or paste the menu
              </Text>
              <span className="h-px flex-1 bg-[var(--color-border)]" />
            </div>
            <TextArea
              label="Menu text"
              value={text}
              onChange={(value) => {
                setText(value);
                setError(null);
              }}
              placeholder={PLACEHOLDER}
              rows={6}
              isDisabled={submitting}
              hasSpellCheck={false}
              htmlMaxLength={80_000}
            />
          </>
        ) : null}

        {file && canUseAi ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Text size="sm" color="secondary">
              {jsonFile
                ? "Thela JSON is checked locally. No AI call is made."
                : "AI reads the file and checks names, prices, and customisations before import."}
            </Text>
            <Button
              label="Paste text instead"
              variant="ghost"
              size="sm"
              onClick={() => {
                setFile(null);
                setError(null);
              }}
              isDisabled={submitting}
            />
          </div>
        ) : null}

        {canUseAi && !file ? (
          <>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_220px]">
              <TextInput
                label="Menu name"
                value={name}
                onChange={setName}
                placeholder="Use the name on the menu"
                isOptional
                isDisabled={submitting}
                htmlName="name"
              />
              <Selector
                label="Currency"
                options={CURRENCIES}
                value={currency}
                onChange={(value) => setCurrency(value ?? "INR")}
                isDisabled={submitting}
              />
            </div>

            <Collapsible
              trigger={
                <Text size="sm" weight="semibold" color="secondary">
                  Source details and AI notes (optional)
                </Text>
              }
              defaultIsOpen={false}
              chevronPosition="start"
            >
              <div className="flex flex-col gap-4 pt-3">
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextInput
                    label="Outlet"
                    value={outlet}
                    onChange={setOutlet}
                    placeholder="Powai, Mumbai"
                    isDisabled={submitting}
                    htmlName="outlet"
                  />
                  <TextInput
                    label="Source link"
                    type="url"
                    value={sourceUrl}
                    onChange={setSourceUrl}
                    placeholder="https://…"
                    isDisabled={submitting}
                    htmlName="sourceUrl"
                  />
                </div>
                <TextInput
                  label="Notes for the AI"
                  value={notes}
                  onChange={setNotes}
                  placeholder="For example: prices include tax; sizes are Half and Full"
                  isDisabled={submitting}
                  htmlName="notes"
                />
              </div>
            </Collapsible>
          </>
        ) : null}

        <div className="flex flex-col-reverse gap-2 border-t border-[var(--color-border)] pt-5 sm:flex-row sm:items-center sm:justify-between">
          <Text size="xsm" color="secondary" className="max-w-[280px] leading-relaxed">
            Imported menus are saved to data/menus when the server can write to disk, and stay available for this
            session.
          </Text>
          <div className="flex items-center justify-end gap-2">
            <Button
              label="Cancel"
              variant="ghost"
              onClick={() => handleDialogOpenChange(false)}
              isDisabled={submitting}
            />
            <Button
              type="submit"
              label={submitLabel}
              variant="primary"
              isLoading={submitting}
              icon={<Icon icon={needsAi ? SparklesIcon : CheckIcon} />}
            />
          </div>
        </div>
      </form>
    </Dialog>
  );
}
