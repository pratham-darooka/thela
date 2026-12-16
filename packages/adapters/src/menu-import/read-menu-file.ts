import { MAX_MENU_TEXT_LENGTH, MenuValidationError, type MenuImportImage } from "@thela/core";
import { errorMessage } from "../internal/http";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const MIN_PDF_TEXT_CHARS = 20;

const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

const TEXT_EXTENSIONS = new Set(["txt", "md", "markdown", "csv"]);
const TEXT_MIMES = new Set(["text/plain", "text/markdown", "text/csv"]);

export type MenuUploadInput = {
  fileName: string;
  mimeType?: string;
  bytes: Uint8Array;
};

export type ParsedMenuUpload =
  | { kind: "json"; value: unknown }
  | { kind: "text"; text: string; format: "text" | "pdf" }
  | { kind: "image"; image: MenuImportImage };

function extensionOf(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot === -1 ? "" : base.slice(dot + 1).toLowerCase();
}

function normalizeMime(mimeType: string | undefined): string {
  return (mimeType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

function toText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function assertTextLength(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length > MAX_MENU_TEXT_LENGTH) {
    throw new MenuValidationError(
      `The menu text is too long (${trimmed.length} characters). Keep it under ${MAX_MENU_TEXT_LENGTH} characters.`,
    );
  }
  return trimmed;
}

/**
 * Read an uploaded menu file into content for the menu importer.
 * JSON menus skip AI. Text and PDF menus become text. Menu photos become images for a vision model.
 */
export async function parseMenuUpload(upload: MenuUploadInput): Promise<ParsedMenuUpload> {
  const extension = extensionOf(upload.fileName);
  const mime = normalizeMime(upload.mimeType);
  const { bytes } = upload;

  if (extension === "json" || mime === "application/json") {
    if (bytes.byteLength > MAX_TEXT_BYTES) throw new MenuValidationError("The JSON file is too large.");
    let value: unknown;
    try {
      value = JSON.parse(toText(bytes)) as unknown;
    } catch {
      throw new MenuValidationError("The JSON file is not valid JSON.");
    }
    return { kind: "json", value };
  }

  if (extension === "pdf" || mime === "application/pdf") {
    if (bytes.byteLength === 0) throw new MenuValidationError("The PDF file is empty.");
    if (bytes.byteLength > MAX_PDF_BYTES) throw new MenuValidationError("The PDF file is too large. Keep it under 20 MB.");
    try {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      const { text } = await extractText(pdf, { mergePages: true });
      const extracted = assertTextLength(Array.isArray(text) ? text.join("\n") : text);
      if (extracted.length < MIN_PDF_TEXT_CHARS) {
        throw new MenuValidationError(
          "This PDF has no selectable text. Take screenshots of the menu pages and upload those images instead.",
        );
      }
      return { kind: "text", text: extracted, format: "pdf" };
    } catch (error) {
      if (error instanceof MenuValidationError) throw error;
      throw new MenuValidationError(`The PDF could not be read: ${errorMessage(error)}`);
    }
  }

  const imageMime = IMAGE_MIME_BY_EXTENSION[extension] ?? mime;
  if (imageMime.startsWith("image/")) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(imageMime)) {
      throw new MenuValidationError("Menu images must be PNG, JPEG, or WebP.");
    }
    if (bytes.byteLength === 0) throw new MenuValidationError("The image file is empty.");
    if (bytes.byteLength > MAX_IMAGE_BYTES) throw new MenuValidationError("Each menu image must be under 8 MB.");
    return {
      kind: "image",
      image: { mediaType: imageMime, base64: Buffer.from(bytes).toString("base64") },
    };
  }

  if (TEXT_EXTENSIONS.has(extension) || TEXT_MIMES.has(mime) || mime.startsWith("text/")) {
    if (bytes.byteLength > MAX_TEXT_BYTES) throw new MenuValidationError("The menu file is too large.");
    const text = assertTextLength(toText(bytes));
    if (text === "") throw new MenuValidationError("The menu file is empty.");
    return { kind: "text", text, format: "text" };
  }

  const label = extension ? `.${extension}` : mime || "this file type";
  throw new MenuValidationError(`Unsupported file type (${label}). Upload a PDF, PNG, JPEG, WebP, .txt, .md, or .json menu.`);
}
