import { describe, expect, it } from "vitest";
import { encodePcm16 } from "../src/lib/pcm";
import {
  appendLiveTranscript,
  cleanTranscriptForPad,
  collectVoiceKeyterms,
  voiceStreamUrl,
} from "../src/lib/voice-stream";

function item(name: string, available = true) {
  return {
    id: name.toLowerCase().replace(/\s+/g, "-"),
    name,
    category: "Mains",
    priceMinor: 1000,
    available,
    optionGroupIds: [],
  };
}

describe("voice stream helpers", () => {
  it("collects valid, distinct, available dish names as keyterms", () => {
    const names = Array.from({ length: 55 }, (_, index) => `Dish ${index + 1}`);
    const menu = {
      items: [
        item("  Sweet   Lassi "),
        item("sweet lassi"),
        item("Sold Out Dish", false),
        item("x".repeat(65)),
        ...names.map((name) => item(name)),
      ],
    };
    const terms = collectVoiceKeyterms(menu);
    expect(terms).toHaveLength(50);
    expect(terms[0]).toBe("Sweet Lassi");
    expect(terms).not.toContain("Sold Out Dish");
    expect(terms).not.toContain("x".repeat(65));
  });

  it("builds a same-origin WebSocket URL with encoded keyterms", () => {
    const menu = { items: [item("Afghani Chaap"), item("Sweet Lassi")] };
    const secure = voiceStreamUrl({ protocol: "https:", host: "thela.example" }, menu);
    expect(secure.startsWith("wss://thela.example/api/voice/stream?keyterms=")).toBe(true);
    const url = new URL(secure.replace("wss:", "https:"));
    expect(JSON.parse(url.searchParams.get("keyterms") ?? "[]")).toEqual(["Afghani Chaap", "Sweet Lassi"]);

    const local = voiceStreamUrl({ protocol: "http:", host: "localhost:3000" }, { items: [] });
    expect(local).toBe("ws://localhost:3000/api/voice/stream");
  });

  it("joins the live transcript to the pad without changing the saved text", () => {
    expect(appendLiveTranscript("", "  two lassi ")).toBe("two lassi");
    expect(appendLiveTranscript("2 full afghani chaap", "add a lassi")).toBe(
      "2 full afghani chaap, add a lassi",
    );
    expect(appendLiveTranscript("2 full afghani chaap,", "add a lassi")).toBe(
      "2 full afghani chaap, add a lassi",
    );
    expect(appendLiveTranscript("2 full afghani chaap", "   ")).toBe("2 full afghani chaap");
    expect(cleanTranscriptForPad("  Add a lassi.  ")).toBe("Add a lassi");
    expect(cleanTranscriptForPad("remove it!")).toBe("remove it");
  });
});

describe("encodePcm16", () => {
  function readSamples(bytes: Uint8Array): number[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const samples: number[] = [];
    for (let offset = 0; offset < bytes.byteLength; offset += 2) samples.push(view.getInt16(offset, true));
    return samples;
  }

  it("converts 16 kHz samples to little-endian signed 16-bit PCM", () => {
    const bytes = encodePcm16(new Float32Array([-1, 0, 1, 2, -2]), 16_000);
    expect(bytes.byteLength).toBe(10);
    expect(readSamples(bytes)).toEqual([-32768, 0, 32767, 32767, -32768]);
    expect(Array.from(bytes.slice(0, 2))).toEqual([0x00, 0x80]);
  });

  it("resamples other browser rates to 100 ms chunks at 16 kHz", () => {
    for (const rate of [48_000, 44_100]) {
      const samples = new Float32Array(Math.round(rate / 10)).fill(0.5);
      const bytes = encodePcm16(samples, rate);
      expect(bytes.byteLength).toBe(3200);
      const values = readSamples(bytes);
      expect(values[0]).toBe(16_384);
      expect(values.at(-1)).toBe(16_384);
    }
  });

  it("returns nothing for an empty frame and rejects unusable rates", () => {
    expect(encodePcm16(new Float32Array(0), 16_000).byteLength).toBe(0);
    expect(() => encodePcm16(new Float32Array(4), 0)).toThrow(RangeError);
    expect(() => encodePcm16(new Float32Array(4), Number.NaN)).toThrow(RangeError);
  });

  it("keeps one 100 ms worklet frame within the relay and provider chunk limit", () => {
    const bytes = encodePcm16(new Float32Array(1_600), 16_000);
    expect(bytes.byteLength).toBe(3200);
    expect(bytes.byteLength).toBeLessThanOrEqual(16_000);
  });
});
