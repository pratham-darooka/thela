/**
 * Browser microphone helpers for live speech to text.
 * Sarvam Realtime Streaming expects raw 16 kHz mono linear16 PCM.
 */

export const TARGET_SAMPLE_RATE = 16_000;
export const PCM_CHUNK_MS = 100;

const WORKLET_PROCESSOR_NAME = "thela-pcm-tap";

const WORKLET_SOURCE = `
class ThelaPcmTapProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frameSize = Math.max(128, Math.round(sampleRate / 10));
    this.buffer = new Float32Array(this.frameSize);
    this.offset = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    let index = 0;
    while (index < channel.length) {
      const take = Math.min(channel.length - index, this.frameSize - this.offset);
      this.buffer.set(channel.subarray(index, index + take), this.offset);
      this.offset += take;
      index += take;
      if (this.offset === this.frameSize) {
        const frame = this.buffer;
        this.port.postMessage(frame, [frame.buffer]);
        this.buffer = new Float32Array(this.frameSize);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor("${WORKLET_PROCESSOR_NAME}", ThelaPcmTapProcessor);
`;

let workletModuleUrl: string | null = null;

function workletUrl(): string {
  if (workletModuleUrl === null) {
    workletModuleUrl = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: "application/javascript" }));
  }
  return workletModuleUrl;
}

/**
 * Resample a mono frame to 16 kHz and convert it to little-endian signed 16-bit PCM.
 * Linear interpolation is enough for speech and keeps the helper dependency-free.
 */
export function encodePcm16(samples: Float32Array, sampleRate: number): Uint8Array {
  if (samples.length === 0) return new Uint8Array(0);
  if (!Number.isFinite(sampleRate) || sampleRate < TARGET_SAMPLE_RATE / 2) {
    throw new RangeError(`Unsupported sample rate: ${sampleRate}`);
  }
  const ratio = sampleRate / TARGET_SAMPLE_RATE;
  const outputLength = Math.max(1, Math.round(samples.length / ratio));
  const bytes = new Uint8Array(outputLength * 2);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < outputLength; index += 1) {
    let sample: number;
    if (ratio === 1) {
      sample = samples[index] ?? 0;
    } else {
      const position = index * ratio;
      const left = Math.floor(position);
      const right = Math.min(samples.length - 1, left + 1);
      const fraction = position - left;
      sample = (samples[left] ?? 0) * (1 - fraction) + (samples[right] ?? 0) * fraction;
    }
    const clamped = Math.max(-1, Math.min(1, sample));
    const value = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(index * 2, value, true);
  }
  return bytes;
}

export type PcmTap = {
  stop(): void;
};

/**
 * Tap a media stream for mono PCM frames without making sound.
 * Uses an AudioWorklet and falls back to ScriptProcessorNode when needed.
 */
export async function createPcmTap(
  context: AudioContext,
  source: AudioNode,
  onFrame: (frame: Float32Array) => void,
): Promise<PcmTap> {
  const sink = context.createGain();
  sink.gain.value = 0;
  sink.connect(context.destination);

  try {
    if (!context.audioWorklet || typeof AudioWorkletNode === "undefined") {
      throw new Error("AudioWorklet is not supported");
    }
    await context.audioWorklet.addModule(workletUrl());
    const node = new AudioWorkletNode(context, WORKLET_PROCESSOR_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: "explicit",
      channelInterpretation: "speakers",
    });
    node.port.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data;
      if (data instanceof Float32Array) onFrame(data);
    };
    source.connect(node);
    node.connect(sink);
    return {
      stop(): void {
        node.port.onmessage = null;
        try {
          source.disconnect(node);
        } catch {
          // The source was already disconnected.
        }
        try {
          node.disconnect();
        } catch {
          // The tap was already disconnected.
        }
        try {
          node.port.close();
        } catch {
          // The port was already closed.
        }
        sink.disconnect();
      },
    };
  } catch {
    // Fall through to the older processor API, which still works in every current browser.
  }

  const node = context.createScriptProcessor(4096, 1, 1);
  node.channelCount = 1;
  node.channelCountMode = "explicit";
  node.onaudioprocess = (event: AudioProcessingEvent) => {
    onFrame(new Float32Array(event.inputBuffer.getChannelData(0)));
  };
  source.connect(node);
  node.connect(sink);
  return {
    stop(): void {
      node.onaudioprocess = null;
      try {
        source.disconnect(node);
      } catch {
        // The source was already disconnected.
      }
      try {
        node.disconnect();
      } catch {
        // The tap was already disconnected.
      }
      sink.disconnect();
    },
  };
}
