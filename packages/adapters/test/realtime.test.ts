import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ProviderError,
  type RealtimeTranscriptEvent,
  type RealtimeTranscriptionRequest,
  type RealtimeTranscriptionSession,
  type StreamingSpeechToText,
} from "@thela/core";
import {
  SarvamRealtimeSpeechToText,
  attachVoiceStream,
  cleanVoiceStreamKeyterms,
  parseVoiceStreamKeyterms,
  refuseVoiceStream,
  type SarvamRealtimeClientFactory,
  type SarvamRealtimeCloseEvent,
  type SarvamRealtimeConnectArgs,
  type SarvamRealtimeSocket,
  type VoiceStreamServerMessage,
  type VoiceStreamTransport,
} from "../src";

afterEach(() => {
  vi.useRealTimers();
});

type SdkHandlers = {
  open?: () => void;
  message?: (message: unknown) => void;
  close?: (event: SarvamRealtimeCloseEvent) => void;
  error?: (error: Error) => void;
};

class FakeSdkSocket {
  readonly handlers: SdkHandlers = {};
  readonly audio: string[] = [];
  readonly ends: string[] = [];
  closeCalls = 0;
  private resolveOpenGate!: () => void;
  private rejectOpenGate!: (error: Error) => void;
  private readonly openPromise: Promise<void>;

  constructor() {
    this.openPromise = new Promise<void>((resolve, reject) => {
      this.resolveOpenGate = resolve;
      this.rejectOpenGate = reject;
    });
    // Tests that never await opening must not trigger an unhandled rejection.
    void this.openPromise.catch(() => undefined);
  }

  on(event: "open", handler: () => void): void;
  on(event: "message", handler: (message: unknown) => void): void;
  on(event: "close", handler: (event: SarvamRealtimeCloseEvent) => void): void;
  on(event: "error", handler: (error: Error) => void): void;
  on(event: "open" | "message" | "close" | "error", handler: unknown): void {
    if (event === "open") this.handlers.open = handler as () => void;
    else if (event === "message") this.handlers.message = handler as (message: unknown) => void;
    else if (event === "close") this.handlers.close = handler as (event: SarvamRealtimeCloseEvent) => void;
    else this.handlers.error = handler as (error: Error) => void;
  }

  waitForOpen(): Promise<unknown> {
    return this.openPromise;
  }

  sendRealtimeAudioInput(message: { event: "audio_input"; audio: string }): void {
    this.audio.push(message.audio);
  }

  sendRealtimeEnd(message: { event: "end" }): void {
    this.ends.push(message.event);
  }

  close(): void {
    this.closeCalls += 1;
    this.handlers.close?.({ code: 1000, reason: "" });
  }

  resolveOpen(): void {
    this.handlers.open?.();
    this.resolveOpenGate();
  }

  rejectOpening(error: Error): void {
    this.rejectOpenGate(error);
  }

  emitMessage(message: unknown): void {
    this.handlers.message?.(message);
  }

  serverClose(code: number | undefined, reason: unknown): void {
    this.handlers.close?.({ ...(code !== undefined ? { code } : {}), reason });
  }
}

function fakeFactory(): {
  factory: SarvamRealtimeClientFactory;
  calls: Array<{ apiKey: string; args: SarvamRealtimeConnectArgs }>;
  sockets: FakeSdkSocket[];
} {
  const calls: Array<{ apiKey: string; args: SarvamRealtimeConnectArgs }> = [];
  const sockets: FakeSdkSocket[] = [];
  const factory: SarvamRealtimeClientFactory = (apiKey) => ({
    connect: async (args) => {
      calls.push({ apiKey, args });
      const socket = new FakeSdkSocket();
      sockets.push(socket);
      return socket as unknown as SarvamRealtimeSocket;
    },
  });
  return { factory, calls, sockets };
}

describe("SarvamRealtimeSpeechToText", () => {
  it("connects with the realtime query shape, streams audio, and maps server events", async () => {
    const { factory, calls, sockets } = fakeFactory();
    const stt = new SarvamRealtimeSpeechToText({ apiKey: "test-key", clientFactory: factory });
    const events: RealtimeTranscriptEvent[] = [];
    const opening = stt.open(
      {
        keyterms: [" Afghani Chaap ", "Sweet Lassi", "afghani chaap", "", "x".repeat(65)],
        prompt: "  menu helper  ",
      },
      (event) => events.push(event),
    );
    const socket = sockets[0];
    if (!socket) throw new Error("fake socket was not created");
    await Promise.resolve();
    expect(calls).toHaveLength(1);

    const call = calls[0]!;
    expect(call.apiKey).toBe("test-key");
    expect(call.args).toMatchObject({
      language_code: "auto",
      model: "saaras:v4",
      stream_type: "fast",
      mode: "transcribe",
      encoding: "linear16",
      sample_rate: "16000",
      endpointing: "vad",
      threshold: "0.3",
      prefix_padding_ms: "300",
      silence_duration_ms: "800",
      min_speech_duration_ms: "200",
      keyterms: JSON.stringify(["Afghani Chaap", "Sweet Lassi"]),
      prompt: "menu helper",
      "Api-Subscription-Key": "test-key",
      reconnectAttempts: 0,
      connectionTimeoutInSeconds: 6,
    });
    expect(call.args.shouldReconnect()).toBe(false);

    socket.resolveOpen();
    const session = await opening;

    socket.emitMessage({ event: "session.begin", request_id: "r1" });
    socket.emitMessage({ event: "transcript.partial", utterance_idx: 0, text: "two full", language: "en-IN" });
    socket.emitMessage({ event: "vad.speech_start", utterance_idx: 0 });
    socket.emitMessage({ event: "vad.speech_end", utterance_idx: 0 });
    socket.emitMessage({ event: "transcript.partial", text: 42 });
    socket.emitMessage({
      event: "error",
      code: "invalid_config",
      is_fatal: false,
      message: "rejected key test-key value",
    });

    expect(events).toEqual([
      { type: "partial", utteranceIndex: 0, text: "two full", languageCode: "en-IN" },
      { type: "speech_start", utteranceIndex: 0 },
      { type: "speech_end", utteranceIndex: 0 },
      {
        type: "error",
        code: "invalid_config",
        message: "Live transcription stopped unexpectedly.",
        fatal: false,
        detail: "rejected key [redacted] value",
      },
    ]);

    session.sendAudio(new Uint8Array([1, 2, 3]));
    expect(socket.audio).toEqual(["AQID"]);
    session.sendAudio(new Uint8Array());
    expect(socket.audio).toHaveLength(1);
    expect(() => session.sendAudio(new Uint8Array(16_001))).toThrow(ProviderError);

    session.end();
    session.end();
    expect(socket.ends).toEqual(["end"]);
    session.sendAudio(new Uint8Array([9]));
    expect(socket.audio).toHaveLength(1);

    socket.emitMessage({ event: "transcript.final", utterance_idx: 0, text: "two full afghani chaap" });
    expect(events[events.length - 1]).toEqual({
      type: "final",
      utteranceIndex: 0,
      text: "two full afghani chaap",
      languageCode: null,
    });

    socket.emitMessage({ event: "session.end", request_id: "r1" });
    expect(socket.closeCalls).toBe(1);
    expect(events[events.length - 1]).toEqual({ type: "closed", code: 1000, reason: "session_end" });

    socket.emitMessage({ event: "transcript.partial", text: "ignored after end" });
    session.close();
    expect(socket.closeCalls).toBe(1);
  });

  it("omits keyterms for the legacy realtime model and honors a configured language", async () => {
    const { factory, calls, sockets } = fakeFactory();
    const stt = new SarvamRealtimeSpeechToText({
      apiKey: "k",
      model: "saaras:v3-realtime",
      languageCode: "hi-IN",
      streamType: "balanced",
      clientFactory: factory,
    });
    const opening = stt.open({ keyterms: ["Sweet Lassi"] }, () => undefined);
    await Promise.resolve();
    expect(calls[0]?.args).toMatchObject({
      language_code: "hi-IN",
      model: "saaras:v3-realtime",
      stream_type: "balanced",
    });
    expect(calls[0]?.args.keyterms).toBeUndefined();
    sockets[0]?.resolveOpen();
    const session = await opening;
    session.close();
    expect(sockets[0]?.closeCalls).toBe(1);
  });

  it("rejects unsupported models and languages before connecting", async () => {
    const { factory, calls } = fakeFactory();
    const legacyRest = new SarvamRealtimeSpeechToText({ apiKey: "k", model: "saaras:v3", clientFactory: factory });
    await expect(legacyRest.open({}, () => undefined)).rejects.toThrow(/saaras:v4/);
    const badLanguage = new SarvamRealtimeSpeechToText({ apiKey: "k", languageCode: "od-IN", clientFactory: factory });
    await expect(badLanguage.open({}, () => undefined)).rejects.toThrow(/does not support language/);
    expect(calls).toHaveLength(0);
  });

  it("maps an open failure to ProviderError and redacts the key", async () => {
    const { factory, calls, sockets } = fakeFactory();
    const events: RealtimeTranscriptEvent[] = [];
    const stt = new SarvamRealtimeSpeechToText({ apiKey: "secret-key", clientFactory: factory });
    const opening = stt.open({}, (event) => events.push(event));
    await Promise.resolve();
    sockets[0]?.rejectOpening(new Error("handshake failed for secret-key"));
    const error = await opening.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as Error).message).toContain("handshake failed for [redacted]");
    expect((error as Error).message).not.toContain("secret-key");
    expect(sockets[0]?.closeCalls).toBe(1);
    expect(events).toEqual([]);
    expect(calls[0]?.args).toBeTruthy();
  });

  it("emits one close event when the socket closes unexpectedly", async () => {
    const { factory, sockets } = fakeFactory();
    const stt = new SarvamRealtimeSpeechToText({ apiKey: "secret-key", clientFactory: factory });
    const events: RealtimeTranscriptEvent[] = [];
    const opening = stt.open({}, (event) => events.push(event));
    await Promise.resolve();
    sockets[0]?.resolveOpen();
    const session = await opening;
    sockets[0]?.serverClose(1011, "server restarted secret-key");
    sockets[0]?.serverClose(1011, "duplicate");
    session.close();
    expect(events).toEqual([{ type: "closed", code: 1011, reason: "server restarted [redacted]" }]);
    expect(sockets[0]?.closeCalls).toBe(0);
  });
});

class FakeTransport implements VoiceStreamTransport {
  open = true;
  readonly sent: string[] = [];
  closed: { code: number; reason: string } | null = null;
  private messageHandler: ((data: Uint8Array, isBinary: boolean) => void) | null = null;
  private closeHandler: (() => void) | null = null;

  isOpen(): boolean {
    return this.open;
  }

  send(payload: string): void {
    if (!this.open) throw new Error("transport is closed");
    this.sent.push(payload);
  }

  close(code: number, reason: string): void {
    if (!this.open) return;
    this.open = false;
    this.closed = { code, reason };
    this.closeHandler?.();
  }

  onMessage(handler: (data: Uint8Array, isBinary: boolean) => void): void {
    this.messageHandler = handler;
  }

  onClose(handler: () => void): void {
    this.closeHandler = handler;
  }

  emitBinary(data: Uint8Array): void {
    this.messageHandler?.(data, true);
  }

  emitJson(value: unknown): void {
    this.messageHandler?.(new TextEncoder().encode(JSON.stringify(value)), false);
  }

  clientDisconnect(): void {
    this.open = false;
    this.closeHandler?.();
  }

  messages(): VoiceStreamServerMessage[] {
    return this.sent.map((payload) => JSON.parse(payload) as VoiceStreamServerMessage);
  }
}

class FakeRealtimeSession implements RealtimeTranscriptionSession {
  readonly audio: Uint8Array[] = [];
  endCalls = 0;
  closeCalls = 0;

  sendAudio(chunk: Uint8Array): void {
    this.audio.push(chunk);
  }

  end(): void {
    this.endCalls += 1;
  }

  close(): void {
    this.closeCalls += 1;
  }
}

class FakeStreamingStt implements StreamingSpeechToText {
  readonly requests: RealtimeTranscriptionRequest[] = [];
  readonly sessions: FakeRealtimeSession[] = [];
  private onEvent: ((event: RealtimeTranscriptEvent) => void) | null = null;
  gate: Promise<void> | null = null;
  fail: Error | null = null;

  async open(
    request: RealtimeTranscriptionRequest,
    onEvent: (event: RealtimeTranscriptEvent) => void,
  ): Promise<RealtimeTranscriptionSession> {
    this.requests.push(request);
    if (this.fail) throw this.fail;
    if (this.gate) await this.gate;
    this.onEvent = onEvent;
    const session = new FakeRealtimeSession();
    this.sessions.push(session);
    return session;
  }

  emit(event: RealtimeTranscriptEvent): void {
    this.onEvent?.(event);
  }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("voice stream relay", () => {
  it("buffers audio and stop before upstream opens, then forwards and finalizes once", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const stt = new FakeStreamingStt();
    stt.gate = gate;
    const transport = new FakeTransport();
    const logs: string[] = [];
    attachVoiceStream({
      transport,
      stt,
      keyterms: [" Sweet Lassi ", "sweet lassi", "x".repeat(65)],
      languageCode: "en-IN",
      log: (message) => logs.push(message),
    });
    await flushMicrotasks();

    expect(stt.requests).toEqual([{ languageCode: "en-IN", keyterms: ["Sweet Lassi"] }]);
    expect(transport.sent).toEqual([]);

    transport.emitBinary(new Uint8Array([1, 2]));
    transport.emitBinary(new Uint8Array([3, 4]));
    transport.emitJson({ type: "stop" });

    release();
    await flushMicrotasks();

    const session = stt.sessions[0]!;
    expect(transport.messages()).toEqual([{ type: "ready" }]);
    expect(session.audio).toEqual([new Uint8Array([1, 2]), new Uint8Array([3, 4])]);
    expect(session.endCalls).toBe(1);

    stt.emit({ type: "partial", utteranceIndex: 0, text: "two full", languageCode: null });
    expect(transport.messages()).toEqual([
      { type: "ready" },
      { type: "partial", text: "two full" },
    ]);

    transport.emitBinary(new Uint8Array([5, 6]));
    expect(session.audio).toHaveLength(2);

    stt.emit({ type: "final", utteranceIndex: 0, text: "two full afghani chaap", languageCode: null });
    stt.emit({ type: "partial", utteranceIndex: 0, text: "late partial", languageCode: null });
    expect(transport.messages()).toEqual([
      { type: "ready" },
      { type: "partial", text: "two full" },
      { type: "final", text: "two full afghani chaap" },
    ]);
    expect(transport.closed).toEqual({ code: 1000, reason: "final" });
    expect(session.closeCalls).toBe(1);
    expect(logs).toEqual([]);
  });

  it("forwards audio and stop after ready and ignores invalid chunks", async () => {
    const stt = new FakeStreamingStt();
    const transport = new FakeTransport();
    attachVoiceStream({ transport, stt, log: () => undefined });
    await flushMicrotasks();
    expect(transport.messages()).toEqual([{ type: "ready" }]);

    transport.emitBinary(new Uint8Array());
    transport.emitBinary(new Uint8Array([1, 2, 3]));
    transport.emitBinary(new Uint8Array(16_002));
    transport.emitBinary(new Uint8Array([7, 8, 9, 10]));
    expect(transport.messages()).toEqual([
      { type: "ready" },
      { type: "error", code: "INVALID_AUDIO_CHUNK", message: "An audio chunk was ignored.", fatal: false },
      { type: "error", code: "INVALID_AUDIO_CHUNK", message: "An audio chunk was ignored.", fatal: false },
    ]);

    const session = stt.sessions[0]!;
    expect(session.audio).toEqual([new Uint8Array([7, 8, 9, 10])]);

    transport.emitJson({ type: "stop" });
    transport.emitJson({ type: "stop" });
    transport.emitJson({ type: "unknown" });
    transport.emitBinary(new Uint8Array([11, 12]));
    expect(session.endCalls).toBe(1);
    expect(session.audio).toHaveLength(1);

    stt.emit({ type: "final", utteranceIndex: 0, text: "a lassi", languageCode: null });
    expect(transport.messages().at(-1)).toEqual({ type: "final", text: "a lassi" });
    expect(transport.closed).toEqual({ code: 1000, reason: "final" });
  });

  it("closes with a fallback signal when the provider does not finalize after stop", async () => {
    vi.useFakeTimers();
    const stt = new FakeStreamingStt();
    const transport = new FakeTransport();
    const logs: string[] = [];
    attachVoiceStream({
      transport,
      stt,
      timeouts: { drainMs: 1_000 },
      log: (message) => logs.push(message),
    });
    await flushMicrotasks();
    transport.emitJson({ type: "stop" });
    expect(stt.sessions[0]?.endCalls).toBe(1);

    vi.advanceTimersByTime(999);
    expect(transport.closed).toBeNull();
    vi.advanceTimersByTime(1);
    expect(transport.closed).toEqual({ code: 1011, reason: "drain_timeout" });
    expect(stt.sessions[0]?.closeCalls).toBe(1);
    expect(logs).toContain("voice stream drain timeout");

    stt.emit({ type: "final", utteranceIndex: 0, text: "too late", languageCode: null });
    expect(transport.messages().some((message) => message.type === "final")).toBe(false);
  });

  it("reports open failure as a structured error and closes with 1011", async () => {
    const stt = new FakeStreamingStt();
    stt.fail = new ProviderError("sarvam", "HTTP 403 invalid key");
    const transport = new FakeTransport();
    const logs: string[] = [];
    attachVoiceStream({ transport, stt, log: (message) => logs.push(message) });
    await flushMicrotasks();
    expect(transport.messages()).toEqual([
      {
        type: "error",
        code: "VOICE_STREAM_UNAVAILABLE",
        message: "Live transcription is not available. Please try again.",
        fatal: true,
      },
    ]);
    expect(transport.closed).toEqual({ code: 1011, reason: "voice_stream_unavailable" });
    expect(logs.some((line) => line.includes("upstream open failed"))).toBe(true);
  });

  it("closes an upstream session that opens after the browser has gone", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const stt = new FakeStreamingStt();
    stt.gate = gate;
    const transport = new FakeTransport();
    attachVoiceStream({ transport, stt, log: () => undefined });
    await flushMicrotasks();
    transport.clientDisconnect();
    release();
    await flushMicrotasks();
    expect(stt.sessions[0]?.closeCalls).toBe(1);
    expect(transport.sent).toEqual([]);
    expect(transport.closed).toBeNull();
  });

  it("refuses overloaded pending buffers before forwarding audio", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const stt = new FakeStreamingStt();
    stt.gate = gate;
    const transport = new FakeTransport();
    attachVoiceStream({
      transport,
      stt,
      timeouts: { openMs: 60_000 },
      log: () => undefined,
    });
    await flushMicrotasks();
    const chunk = new Uint8Array(3_200);
    for (let index = 0; index < 21; index += 1) transport.emitBinary(chunk);
    expect(transport.messages()).toEqual([
      {
        type: "error",
        code: "VOICE_STREAM_OVERLOADED",
        message: "Live transcription could not start in time.",
        fatal: true,
      },
    ]);
    expect(transport.closed).toEqual({ code: 1011, reason: "voice_stream_overloaded" });
    release();
    await flushMicrotasks();
    expect(stt.sessions[0]?.audio).toEqual([]);
    expect(stt.sessions[0]?.closeCalls).toBe(1);
  });

  it("ends the utterance when the provider closes during VAD and handles provider errors", async () => {
    const stt = new FakeStreamingStt();
    const transport = new FakeTransport();
    const logs: string[] = [];
    attachVoiceStream({ transport, stt, log: (message) => logs.push(message) });
    await flushMicrotasks();

    stt.emit({
      type: "error",
      code: "internal_error",
      message: "Live transcription stopped unexpectedly.",
      fatal: true,
      detail: "provider boom",
    });
    expect(transport.messages().at(-1)).toEqual({
      type: "error",
      code: "VOICE_STREAM_UNAVAILABLE",
      message: "Live transcription stopped. Please try again.",
      fatal: true,
    });
    expect(transport.closed).toEqual({ code: 1011, reason: "provider_error" });
    expect(logs.some((line) => line.includes("provider boom"))).toBe(true);
  });

  it("closes the browser stream with 1011 when upstream closes on its own", async () => {
    const stt = new FakeStreamingStt();
    const transport = new FakeTransport();
    attachVoiceStream({ transport, stt, log: () => undefined });
    await flushMicrotasks();
    stt.emit({ type: "closed", code: 1006, reason: "drop" });
    expect(transport.messages()).toEqual([{ type: "ready" }]);
    expect(transport.closed).toEqual({ code: 1011, reason: "upstream_closed" });
  });

  it("sends a refusal without opening a provider socket", () => {
    const transport = new FakeTransport();
    refuseVoiceStream(transport, {
      code: "VOICE_RATE_LIMITED",
      message: "Voice demo limit reached. Type your order, or try again in 2 minutes.",
      fatal: true,
      retryAfterSeconds: 120,
    });
    expect(transport.messages()).toEqual([
      {
        type: "error",
        code: "VOICE_RATE_LIMITED",
        message: "Voice demo limit reached. Type your order, or try again in 2 minutes.",
        fatal: true,
        retryAfterSeconds: 120,
      },
    ]);
    expect(transport.closed).toEqual({ code: 1000, reason: "voice_rate_limited" });

    const closed = new FakeTransport();
    closed.open = false;
    expect(() => refuseVoiceStream(closed, { code: "X", message: "x", fatal: true })).not.toThrow();
    expect(closed.sent).toEqual([]);
  });

  it("fails with a timeout when the provider never opens and closes a late session", async () => {
    vi.useFakeTimers();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const stt = new FakeStreamingStt();
    stt.gate = gate;
    const transport = new FakeTransport();
    attachVoiceStream({
      transport,
      stt,
      timeouts: { openMs: 100 },
      log: () => undefined,
    });
    await flushMicrotasks();
    vi.advanceTimersByTime(100);
    expect(transport.messages()).toEqual([
      {
        type: "error",
        code: "VOICE_STREAM_TIMEOUT",
        message: "Live transcription took too long to start. Please try again.",
        fatal: true,
      },
    ]);
    expect(transport.closed).toEqual({ code: 1011, reason: "voice_stream_timeout" });
    release();
    await flushMicrotasks();
    expect(stt.sessions[0]?.closeCalls).toBe(1);
    expect(stt.sessions[0]?.audio).toEqual([]);
  });

  it("closes an idle stream and ends an utterance that reaches the maximum duration", async () => {
    vi.useFakeTimers();
    const idleStt = new FakeStreamingStt();
    const idleTransport = new FakeTransport();
    attachVoiceStream({
      transport: idleTransport,
      stt: idleStt,
      timeouts: { idleMs: 500 },
      log: () => undefined,
    });
    await flushMicrotasks();
    vi.advanceTimersByTime(499);
    expect(idleTransport.closed).toBeNull();
    vi.advanceTimersByTime(1);
    expect(idleTransport.closed).toEqual({ code: 1008, reason: "idle_timeout" });
    expect(idleStt.sessions[0]?.closeCalls).toBe(1);

    const longStt = new FakeStreamingStt();
    const longTransport = new FakeTransport();
    attachVoiceStream({
      transport: longTransport,
      stt: longStt,
      timeouts: { idleMs: 5_000, maxUtteranceMs: 1_000, drainMs: 300 },
      log: () => undefined,
    });
    await flushMicrotasks();
    vi.advanceTimersByTime(1_000);
    expect(longStt.sessions[0]?.endCalls).toBe(1);
    expect(longTransport.closed).toBeNull();
    vi.advanceTimersByTime(300);
    expect(longTransport.closed).toEqual({ code: 1011, reason: "drain_timeout" });
    expect(longStt.sessions[0]?.closeCalls).toBe(1);
  });

  it("cleans and parses keyterm query lists", () => {
    expect(cleanVoiceStreamKeyterms("not an array")).toEqual([]);
    const terms = Array.from({ length: 55 }, (_, index) => `Dish ${index + 1}`);
    const many = cleanVoiceStreamKeyterms(["Sweet  Lassi", "sweet lassi", "", "x".repeat(65), ...terms]);
    expect(many).toHaveLength(50);
    expect(many[0]).toBe("Sweet Lassi");
    expect(parseVoiceStreamKeyterms(JSON.stringify(["Afghani Chaap", 42]))).toEqual(["Afghani Chaap"]);
    expect(parseVoiceStreamKeyterms("{bad json")).toEqual([]);
    expect(parseVoiceStreamKeyterms(null)).toEqual([]);
  });
});
