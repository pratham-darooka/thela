import type { Menu } from "@thela/core";

export const VOICE_STREAM_PATH = "/api/voice/stream";
export const VOICE_KEYTERM_LIMIT = 50;
export const VOICE_KEYTERM_MAX_LENGTH = 64;

/** Menu dish names help Saaras recognize items. The server accepts at most 50 terms of 64 characters. */
export function collectVoiceKeyterms(menu: Pick<Menu, "items">): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const item of menu.items) {
    if (!item.available) continue;
    const term = item.name.replace(/\s+/g, " ").trim();
    if (term.length === 0 || term.length > VOICE_KEYTERM_MAX_LENGTH) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    terms.push(term);
    if (terms.length >= VOICE_KEYTERM_LIMIT) break;
  }
  return terms;
}

/** Build the same-origin WebSocket URL for live speech to text. */
export function voiceStreamUrl(location: Pick<Location, "protocol" | "host">, menu: Pick<Menu, "items">): string {
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  const keyterms = collectVoiceKeyterms(menu);
  const query = keyterms.length > 0 ? `?keyterms=${encodeURIComponent(JSON.stringify(keyterms))}` : "";
  return `${scheme}//${location.host}${VOICE_STREAM_PATH}${query}`;
}

/** Join the editable pad text and the current live transcript exactly as the pad displays them. */
export function appendLiveTranscript(base: string, live: string): string {
  const right = live.trim();
  if (right.length === 0) return base;
  const left = base.trimEnd();
  if (left.length === 0) return right;
  return /[,;]$/.test(left) ? `${left} ${right}` : `${left}, ${right}`;
}

/** Strip sentence punctuation from a voice phrase before it joins the order pad. */
export function cleanTranscriptForPad(transcript: string): string {
  return transcript.trim().replace(/[.!?]+$/g, "").trim();
}
