// The Web Audio node that hands raw audio from the audio thread to the page,
// in mono chunks of about 20 ms.
//
// It is an AudioWorklet (Safari 14.5 and later on iPhone, every current
// browser). The worklet's code is loaded from a Blob URL, so it lives in
// this file and needs no file in public/. If the worklet cannot be loaded,
// the older ScriptProcessorNode does the same job.
//
// The node's output is silent and goes to the speakers only so that every
// browser keeps pulling audio through it.

export type CaptureNode = {
  input: AudioNode;
  kind: "worklet" | "script";
  disconnect(): void;
};

const PROCESSOR_NAME = "rawi-capture";

const WORKLET_SOURCE = `
class RawiCapture extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const chunk = options && options.processorOptions && options.processorOptions.chunk;
    this.size = chunk > 0 ? chunk : 1024;
    this.buffer = new Float32Array(this.size);
    this.fill = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (input && input.length > 0) {
      const channel = input[0];
      let i = 0;
      while (i < channel.length) {
        const take = Math.min(channel.length - i, this.size - this.fill);
        this.buffer.set(channel.subarray(i, i + take), this.fill);
        this.fill += take;
        i += take;
        if (this.fill === this.size) {
          this.port.postMessage(this.buffer, [this.buffer.buffer]);
          this.buffer = new Float32Array(this.size);
          this.fill = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("${PROCESSOR_NAME}", RawiCapture);
`;

// Contexts that already hold the processor.
const loaded = new WeakSet<BaseAudioContext>();

async function loadWorklet(context: BaseAudioContext): Promise<boolean> {
  if (loaded.has(context)) return true;
  if (!context.audioWorklet || typeof AudioWorkletNode === "undefined") return false;
  const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: "text/javascript" }));
  try {
    await context.audioWorklet.addModule(url);
    loaded.add(context);
    return true;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function createCaptureNode(
  context: AudioContext,
  onSamples: (samples: Float32Array) => void,
): Promise<CaptureNode> {
  const chunk = Math.max(128, Math.round(context.sampleRate / 50));
  const silent = context.createGain();
  silent.gain.value = 0;
  silent.connect(context.destination);

  if (await loadWorklet(context)) {
    const node = new AudioWorkletNode(context, PROCESSOR_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      // Several input channels are mixed down to one before the worklet.
      channelCount: 1,
      channelCountMode: "explicit",
      channelInterpretation: "speakers",
      processorOptions: { chunk },
    });
    node.port.onmessage = (event: MessageEvent<Float32Array>) => onSamples(event.data);
    node.connect(silent);
    return {
      input: node,
      kind: "worklet",
      disconnect() {
        node.port.onmessage = null;
        node.disconnect();
        silent.disconnect();
      },
    };
  }

  const node = context.createScriptProcessor(2048, 1, 1);
  node.channelCount = 1;
  node.channelCountMode = "explicit";
  node.onaudioprocess = (event) => onSamples(event.inputBuffer.getChannelData(0).slice());
  node.connect(silent);
  return {
    input: node,
    kind: "script",
    disconnect() {
      node.onaudioprocess = null;
      node.disconnect();
      silent.disconnect();
    },
  };
}

type AudioContextClass = typeof AudioContext;

// Makes and starts an AudioContext. Call it inside a tap: iPhone Safari
// keeps a context silent unless a tap started it.
export function newAudioContext(): AudioContext {
  const Context =
    typeof window === "undefined"
      ? undefined
      : (window.AudioContext ??
        (window as unknown as { webkitAudioContext?: AudioContextClass }).webkitAudioContext);
  if (!Context) throw new Error("Web Audio is not available");
  const context = new Context({ latencyHint: "interactive" });
  // Not awaited: the call must happen in the tap, its answer can come later.
  void context.resume().catch(() => {});
  return context;
}

// Resolves when `promise` does, or after `ms`, whichever is first.
export function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}
