import {
  ACCEPTED_AUDIO_TYPES,
  MAX_FILE_BYTES,
  type AcceptedAudioType,
} from "@/lib/asr/contract";

// Browsers label the same audio formats in several ways. The speech service
// accepts only the names in the contract, so every other common label is
// mapped to the contract name for the same format before upload. The bytes
// are not changed.
const TYPE_ALIASES: Record<string, AcceptedAudioType> = {
  "audio/wave": "audio/wav",
  "audio/vnd.wave": "audio/wav",
  "audio/mp3": "audio/mpeg",
  "audio/x-mp3": "audio/mpeg",
  "audio/x-mpeg": "audio/mpeg",
  // iPhone voice memos and most .m4a files: AAC audio in an MP4 container.
  "audio/x-m4a": "audio/mp4",
  "audio/m4a": "audio/mp4",
  "audio/aac": "audio/mp4",
  "audio/mp4a-latm": "audio/mp4",
  "audio/x-flac": "audio/flac",
  "audio/opus": "audio/ogg",
  "application/ogg": "audio/ogg",
};

const EXTENSION_TYPES: Record<string, AcceptedAudioType> = {
  wav: "audio/wav",
  webm: "audio/webm",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  flac: "audio/flac",
};

export type AudioFileProblem = "empty" | "too_large" | "unsupported";

export type PreparedAudio =
  | { ok: true; file: File }
  | { ok: false; problem: AudioFileProblem; message: string };

function isAccepted(type: string): type is AcceptedAudioType {
  return (ACCEPTED_AUDIO_TYPES as readonly string[]).includes(type);
}

// Works out the contract type for a file from its label, then its name.
export function contractAudioType(
  name: string,
  type: string,
): AcceptedAudioType | null {
  const label = type.split(";")[0].trim().toLowerCase();
  if (isAccepted(label)) return label;
  if (label in TYPE_ALIASES) return TYPE_ALIASES[label];
  // A missing or generic label says nothing, so the file name decides. Any
  // other label, such as video/quicktime, is a real answer and is refused.
  if (label === "" || label === "application/octet-stream") {
    const extension = name.includes(".")
      ? name.slice(name.lastIndexOf(".") + 1).toLowerCase()
      : "";
    return EXTENSION_TYPES[extension] ?? null;
  }
  return null;
}

// Checks a clip against the contract limits the browser can see, and returns
// a copy labelled with the type name the speech service accepts.
export function prepareAudioFile(file: File): PreparedAudio {
  if (file.size === 0) {
    return { ok: false, problem: "empty", message: "This file is empty." };
  }
  if (file.size > MAX_FILE_BYTES) {
    return {
      ok: false,
      problem: "too_large",
      message: "This file is larger than 25 MB. Choose a shorter clip.",
    };
  }
  const type = contractAudioType(file.name, file.type);
  if (type === null) {
    return {
      ok: false,
      problem: "unsupported",
      message:
        "This file type is not supported. Use an audio file: WAV, MP3, M4A, FLAC, Ogg or WebM. Video files are not supported.",
    };
  }
  if (file.type === type) return { ok: true, file };
  return { ok: true, file: new File([file], file.name, { type }) };
}
