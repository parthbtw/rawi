import type { LiveErrorCode } from "@/lib/live";
import type { ClientErrorCode, Published, PublishStep } from "@/lib/voicecard/client";
import {
  type CardDraft,
  type DetailsProblems,
  type DraftProblem,
  type DraftResult,
  detailsProblems,
  fixLine,
  linesReady,
} from "@/lib/voicecard/draft";
import type { CardKind, CreateCardResponse } from "@/lib/voicecard/types";

// The steps of making a Voice card on /card/new, as a pure state machine:
// record, check and fix the words, add the details and agree, publish,
// done. The screen keeps the live engine and the network calls; this file
// only says which step comes next, so every path can be tested without a
// microphone or a server.

// What the person chose and typed. Kept when they record again, so a second
// card does not ask for the name twice. kind is chosen before recording: a
// card about the person, or a stall card for their business. On a stall
// card speakerName is the business or stall name and offer what it sells.
export type MakerFields = {
  kind: CardKind;
  speakerName: string;
  offer: string;
  place: string;
  whatsapp: string;
};

// The fields a person types on the details step.
export type MakerTextField = Exclude<keyof MakerFields, "kind">;

export const EMPTY_FIELDS: MakerFields = {
  kind: "person",
  speakerName: "",
  offer: "",
  place: "",
  whatsapp: "",
};

// Why the recorder is back at its start.
export type RecordProblem =
  | "mic_blocked"
  | "mic_busy"
  | "mic_missing"
  | "cannot_record"
  | "too_short"
  | "no_words"
  | "audio"
  | "failed";

// Why publishing stopped, as the screen words it.
export type PublishProblem =
  | "network"
  | "cards_full"
  | "rate_limited"
  | "unavailable"
  | "audio_invalid"
  | "failed";

// A card the server made, kept so that trying again does not make a
// second one, and whether its recording arrived, so it is not sent twice.
// Its upload link works for 2 hours.
export type CreatedCard = { response: CreateCardResponse; at: number; uploaded: boolean };

// A made card is used again only while its upload link has time left to
// send the recording.
export const RESUME_WINDOW_MS = 100 * 60 * 1000;

export type MakerState =
  | { step: "record"; fields: MakerFields; problem: RecordProblem | null }
  | { step: "check"; fields: MakerFields; draft: CardDraft }
  | { step: "details"; fields: MakerFields; draft: CardDraft; showProblems: boolean }
  | {
      step: "publishing";
      fields: MakerFields;
      draft: CardDraft;
      phase: PublishStep;
      created: CreatedCard | null;
    }
  | {
      step: "failed";
      fields: MakerFields;
      draft: CardDraft;
      problem: PublishProblem;
      created: CreatedCard | null;
    }
  | { step: "done"; fields: MakerFields; published: Published };

export type MakerAction =
  | { type: "drafted"; result: DraftResult }
  // A recording handed over from another screen, such as Listen.
  | { type: "handedOver"; result: DraftResult }
  | { type: "recordFailed"; problem: RecordProblem }
  | { type: "recordAgain" }
  // The first choice, before recording: a card about me or a stall card.
  | { type: "setKind"; kind: CardKind }
  | { type: "fixLine"; id: number; text: string }
  | { type: "toDetails" }
  | { type: "backToCheck" }
  | { type: "edit"; field: MakerTextField; value: string }
  | { type: "agree" }
  | { type: "phase"; phase: PublishStep }
  | { type: "created"; response: CreateCardResponse; at: number }
  | { type: "uploaded" }
  | { type: "published"; published: Published }
  | { type: "publishFailed"; code: ClientErrorCode }
  | { type: "retry"; at: number }
  | { type: "backToDetails" };

export function initialMakerState(fields: MakerFields = EMPTY_FIELDS): MakerState {
  return { step: "record", fields, problem: null };
}

export function recordProblemOf(problem: DraftProblem): RecordProblem {
  switch (problem) {
    case "too_short":
      return "too_short";
    case "no_words":
      return "no_words";
    case "no_recording":
    case "unreadable":
    case "wrong_format":
    case "too_long":
    case "too_large":
      return "audio";
  }
}

// The live engine's reason for not recording, as something the person can
// do about it.
export function recordProblemOfLive(code: LiveErrorCode | null): RecordProblem {
  switch (code) {
    case "permission_denied":
      return "mic_blocked";
    case "microphone_busy":
      return "mic_busy";
    case "no_microphone":
      return "mic_missing";
    case "insecure_context":
    case "unsupported":
      return "cannot_record";
    default:
      return "failed";
  }
}

export function publishProblemOf(code: ClientErrorCode): PublishProblem {
  switch (code) {
    case "network":
    case "upload_failed":
      return "network";
    case "cards_full":
      return "cards_full";
    case "rate_limited":
      return "rate_limited";
    case "cards_unavailable":
      return "unavailable";
    case "audio_invalid":
      return "audio_invalid";
    default:
      return "failed";
  }
}

function hasProblems(problems: DetailsProblems): boolean {
  return Object.keys(problems).length > 0;
}

export function makerReducer(state: MakerState, action: MakerAction): MakerState {
  switch (action.type) {
    case "drafted":
      if (state.step !== "record") return state;
      return action.result.ok
        ? { step: "check", fields: state.fields, draft: action.result.draft }
        : { step: "record", fields: state.fields, problem: recordProblemOf(action.result.problem) };
    case "handedOver":
      // A newer recording takes the place of the one being checked, but
      // never of a card on its way to the server. The fields typed stay.
      if (state.step === "publishing") return state;
      return makerReducer(initialMakerState(state.fields), { type: "drafted", result: action.result });
    case "recordFailed":
      if (state.step !== "record") return state;
      return { ...state, problem: action.problem };
    case "recordAgain":
      if (state.step === "publishing") return state;
      return initialMakerState(state.fields);
    case "setKind":
      // Chosen before recording only, so the words spoken fit the card.
      if (state.step !== "record") return state;
      return { ...state, fields: { ...state.fields, kind: action.kind } };
    case "fixLine":
      if (state.step !== "check") return state;
      return { ...state, draft: fixLine(state.draft, action.id, action.text) };
    case "toDetails":
      // Lines the server would refuse, such as every line emptied, are
      // never sent: the person stays on them.
      if (state.step !== "check" || !linesReady(state.draft)) return state;
      return { step: "details", fields: state.fields, draft: state.draft, showProblems: false };
    case "backToCheck":
      if (state.step !== "details") return state;
      return { step: "check", fields: state.fields, draft: state.draft };
    case "edit":
      if (state.step !== "details") return state;
      return { ...state, fields: { ...state.fields, [action.field]: action.value } };
    case "agree":
      if (state.step !== "details") return state;
      // Nothing is sent until every field passes the server's own rules.
      if (hasProblems(detailsProblems(state.fields))) return { ...state, showProblems: true };
      return {
        step: "publishing",
        fields: state.fields,
        draft: state.draft,
        phase: "saving",
        created: null,
      };
    case "phase":
      if (state.step !== "publishing") return state;
      return { ...state, phase: action.phase };
    case "created":
      if (state.step !== "publishing") return state;
      return { ...state, created: { response: action.response, at: action.at, uploaded: false } };
    case "uploaded":
      if (state.step !== "publishing" || state.created === null) return state;
      return { ...state, created: { ...state.created, uploaded: true } };
    case "published":
      if (state.step !== "publishing") return state;
      return { step: "done", fields: state.fields, published: action.published };
    case "publishFailed": {
      if (state.step !== "publishing") return state;
      // A card the server no longer has cannot be finished: start afresh.
      const created = action.code === "not_found" ? null : state.created;
      return {
        step: "failed",
        fields: state.fields,
        draft: state.draft,
        problem: publishProblemOf(action.code),
        created,
      };
    }
    case "retry": {
      if (state.step !== "failed") return state;
      const fresh =
        state.created !== null && action.at - state.created.at < RESUME_WINDOW_MS
          ? state.created
          : null;
      return {
        step: "publishing",
        fields: state.fields,
        draft: state.draft,
        phase: "saving",
        created: fresh,
      };
    }
    case "backToDetails":
      if (state.step !== "failed") return state;
      return { step: "details", fields: state.fields, draft: state.draft, showProblems: true };
  }
}
