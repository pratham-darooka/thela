export const REPO_URL = "https://github.com/pratham-darooka/thela";
export const LIVE_URL = "https://thela-tawny.vercel.app";

export const SECTION_LINKS = [
  { index: "01", label: "The pad", href: "#kiosk" },
  { index: "02", label: "The slip", href: "#slip" },
  { index: "03", label: "Any menu", href: "#menu" },
  { index: "04", label: "The proof", href: "#proof" },
] as const;

export const PROVIDERS = [
  { name: "Sarvam", role: "Speech to text" },
  { name: "TypeSafe Jev", role: "Intent routing" },
  { name: "OpenAI-compatible", role: "Order parsing" },
  { name: "ElevenLabs", role: "Spoken replies" },
  { name: "Local rules", role: "Works with zero keys" },
] as const;
