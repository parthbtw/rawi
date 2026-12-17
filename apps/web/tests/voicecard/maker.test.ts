// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { LiveErrorCode } from "@/lib/live";
import type { ClientErrorCode, Published } from "@/lib/voicecard/client";
import { type CardDraft, editedLineIds } from "@/lib/voicecard/draft";
import {
  EMPTY_FIELDS,
  type MakerAction,
  type MakerFields,
  type MakerState,
  RESUME_WINDOW_MS,
  type RecordProblem,
  initialMakerState,
  makerReducer,
  publishProblemOf,
  recordProblemOf,
  recordProblemOfLive,
} from "@/lib/voicecard/maker";
import { flatPattern } from "@/lib/voicecard/pattern";
import type { CreateCardResponse, PublicCard } from "@/lib/voicecard/types";

const DRAFT: CardDraft = {
  wav: new Blob([new Uint8Array(44)], { type: "audio/wav" }),
  duration: 4.2,
  pattern: flatPattern(),
  modelId: "parthbtw/rawi-emirati-asr",
  lines: [
    { id: 0, start: 0.2, end: 1.9, modelText: "حياكم الله", text: "حياكم الله" },
    { id: 1, start: 2.1, end: 4.0, modelText: "هذا بشت", text: "هذا بشت" },
  ],
};
const FIELDS: MakerFields = { kind: "person", speakerName: "Umm Saeed", offer: "", place: "Liwa", whatsapp: "" };
const ID = "0b6f3a2e-1c4d-4e5f-8a9b-0c1d2e3f4a5b";
const TOKEN = "A".repeat(43);
const CREATED: CreateCardResponse = {
  id: ID,
  owner_token: TOKEN,
  upload: { url: "https://storage.test/upload?token=t", method: "PUT", content_type: "audio/wav" },
  delete_path: `/card/${ID}/delete#${TOKEN}`,
};
const PUBLISHED: Published = {
  card: { id: ID } as PublicCard,
  ownerToken: TOKEN,
  deletePath: CREATED.delete_path,
};

function run(state: MakerState, ...actions: MakerAction[]): MakerState {
  return actions.reduce(makerReducer, state);
}

const atDetails = (fields = FIELDS): MakerState => ({
  step: "details",
  fields,
  draft: DRAFT,
  showProblems: false,
});

const publishing = (): MakerState => run(atDetails(), { type: "agree" });

describe("the card maker's steps", () => {
  it("starts at the recorder with nothing typed", () => {
    expect(initialMakerState()).toEqual({ step: "record", fields: EMPTY_FIELDS, problem: null });
  });

  it("goes to check and fix once the recording makes a draft", () => {
    const state = run(initialMakerState(), { type: "drafted", result: { ok: true, draft: DRAFT } });
    expect(state).toEqual({ step: "check", fields: EMPTY_FIELDS, draft: DRAFT });
  });

  it("checks a recording handed over from Listen, in place of one being checked or published", () => {
    const handed: CardDraft = { ...DRAFT, duration: 9, lines: [DRAFT.lines[0]] };
    const result = { ok: true as const, draft: handed };
    expect(run(initialMakerState(FIELDS), { type: "handedOver", result })).toEqual({
      step: "check",
      fields: FIELDS,
      draft: handed,
    });
    const checking: MakerState = { step: "check", fields: FIELDS, draft: DRAFT };
    expect(run(checking, { type: "handedOver", result })).toEqual({
      step: "check",
      fields: FIELDS,
      draft: handed,
    });
    const done: MakerState = { step: "done", fields: FIELDS, published: PUBLISHED };
    expect(run(done, { type: "handedOver", result })).toMatchObject({ step: "check", draft: handed });
    expect(run(atDetails(), { type: "handedOver", result: { ok: false, problem: "too_short" } })).toEqual(
      { step: "record", fields: FIELDS, problem: "too_short" },
    );
    // A card on its way to the server is never dropped.
    const sending = publishing();
    expect(makerReducer(sending, { type: "handedOver", result })).toBe(sending);
  });

  it("stays at the recorder and says why when the recording cannot be used", () => {
    const state = run(initialMakerState(), {
      type: "drafted",
      result: { ok: false, problem: "no_words" },
    });
    expect(state).toEqual({ step: "record", fields: EMPTY_FIELDS, problem: "no_words" });
    expect(run(state, { type: "recordFailed", problem: "mic_blocked" })).toMatchObject({
      step: "record",
      problem: "mic_blocked",
    });
  });

  it("words every draft problem", () => {
    expect(recordProblemOf("too_short")).toBe("too_short");
    expect(recordProblemOf("no_words")).toBe("no_words");
    for (const problem of ["no_recording", "unreadable", "wrong_format", "too_long", "too_large"] as const) {
      expect(recordProblemOf(problem)).toBe("audio");
    }
  });

  it("keeps the person's fixes to the words", () => {
    const state = run(
      { step: "check", fields: EMPTY_FIELDS, draft: DRAFT },
      { type: "fixLine", id: 1, text: "هذا البشت" },
    );
    expect(state.step).toBe("check");
    if (state.step !== "check") return;
    expect(state.draft.lines[1]).toMatchObject({ modelText: "هذا بشت", text: "هذا البشت" });
    expect(editedLineIds(state.draft)).toEqual([1]);
  });

  it("moves between checking the words and the details, keeping both", () => {
    const check: MakerState = { step: "check", fields: FIELDS, draft: DRAFT };
    const details = run(check, { type: "toDetails" });
    expect(details).toEqual({ step: "details", fields: FIELDS, draft: DRAFT, showProblems: false });
    expect(run(details, { type: "backToCheck" })).toEqual(check);
  });

  it("stays on the words while no line keeps any, so nothing the server refuses is sent", () => {
    const check: MakerState = { step: "check", fields: FIELDS, draft: DRAFT };
    const emptied = run(check, { type: "fixLine", id: 0, text: "" }, { type: "fixLine", id: 1, text: "  " });
    expect(run(emptied, { type: "toDetails" })).toEqual(emptied);
    const tooLong = run(check, { type: "fixLine", id: 1, text: "ب".repeat(501) });
    expect(run(tooLong, { type: "toDetails" })).toEqual(tooLong);
    // One line kept is enough: the emptied one is left off the card.
    const oneKept = run(check, { type: "fixLine", id: 0, text: "" }, { type: "toDetails" });
    expect(oneKept.step).toBe("details");
  });

  it("does not publish until the details pass, and then shows what to fix", () => {
    const empty = run(atDetails(EMPTY_FIELDS), { type: "agree" });
    expect(empty).toMatchObject({ step: "details", showProblems: true });
    const typed = run(
      empty,
      { type: "edit", field: "speakerName", value: "Umm Saeed" },
      { type: "edit", field: "place", value: "Liwa" },
      { type: "edit", field: "whatsapp", value: "12" },
      { type: "agree" },
    );
    expect(typed).toMatchObject({ step: "details", showProblems: true });
    const ready = run(typed, { type: "edit", field: "whatsapp", value: "050 123 4567" }, { type: "agree" });
    expect(ready).toEqual({
      step: "publishing",
      fields: { kind: "person", speakerName: "Umm Saeed", offer: "", place: "Liwa", whatsapp: "050 123 4567" },
      draft: DRAFT,
      phase: "saving",
      created: null,
    });
  });

  it("chooses a stall card before recording, and keeps the choice when recording again", () => {
    const stall = run(initialMakerState(), { type: "setKind", kind: "stall" });
    expect(stall).toEqual({ step: "record", fields: { ...EMPTY_FIELDS, kind: "stall" }, problem: null });
    const checked = run(stall, { type: "drafted", result: { ok: true, draft: DRAFT } });
    expect(checked).toMatchObject({ step: "check", fields: { kind: "stall" } });
    // After recording the kind stays as chosen: the words were spoken for it.
    expect(run(checked, { type: "setKind", kind: "person" })).toBe(checked);
    expect(run(checked, { type: "recordAgain" })).toMatchObject({ step: "record", fields: { kind: "stall" } });
    expect(run(stall, { type: "setKind", kind: "person" })).toEqual(initialMakerState());
  });

  it("publishes a stall card only with the business name, what it sells and a place", () => {
    const stallFields: MakerFields = { ...EMPTY_FIELDS, kind: "stall" };
    const empty = run(atDetails(stallFields), { type: "agree" });
    expect(empty).toMatchObject({ step: "details", showProblems: true });
    const noOffer = run(
      empty,
      { type: "edit", field: "speakerName", value: "Example date stall" },
      { type: "edit", field: "place", value: "Liwa" },
      { type: "agree" },
    );
    expect(noOffer).toMatchObject({ step: "details", showProblems: true });
    const ready = run(noOffer, { type: "edit", field: "offer", value: "Fresh dates" }, { type: "agree" });
    expect(ready).toMatchObject({
      step: "publishing",
      fields: { kind: "stall", speakerName: "Example date stall", offer: "Fresh dates", place: "Liwa", whatsapp: "" },
    });
  });

  it("follows the publishing steps to the finished card", () => {
    const state = run(
      publishing(),
      { type: "phase", phase: "uploading" },
      { type: "created", response: CREATED, at: 1000 },
      { type: "phase", phase: "weaving" },
    );
    expect(state).toMatchObject({
      step: "publishing",
      phase: "weaving",
      created: { response: CREATED, at: 1000, uploaded: false },
    });
    expect(run(state, { type: "published", published: PUBLISHED })).toEqual({
      step: "done",
      fields: FIELDS,
      published: PUBLISHED,
    });
  });

  it("tries again with the card already made while its upload link has time left", () => {
    const failed = run(
      publishing(),
      { type: "created", response: CREATED, at: 1000 },
      { type: "publishFailed", code: "network" },
    );
    expect(failed).toMatchObject({ step: "failed", problem: "network", created: { response: CREATED } });
    expect(run(failed, { type: "retry", at: 1000 + RESUME_WINDOW_MS - 1 })).toMatchObject({
      step: "publishing",
      phase: "saving",
      created: { response: CREATED, at: 1000 },
    });
    expect(run(failed, { type: "retry", at: 1000 + RESUME_WINDOW_MS })).toMatchObject({
      step: "publishing",
      created: null,
    });
  });

  it("remembers that the recording arrived, so trying again does not send it twice", () => {
    const sent = run(
      publishing(),
      { type: "created", response: CREATED, at: 1000 },
      { type: "uploaded" },
      { type: "publishFailed", code: "network" },
    );
    expect(sent).toMatchObject({ step: "failed", created: { response: CREATED, uploaded: true } });
    expect(run(sent, { type: "retry", at: 2000 })).toMatchObject({
      step: "publishing",
      created: { response: CREATED, at: 1000, uploaded: true },
    });
    // Before the card exists there is nothing to mark.
    const early = publishing();
    expect(run(early, { type: "uploaded" })).toBe(early);
  });

  it("starts afresh when the server no longer has the card", () => {
    const failed = run(
      publishing(),
      { type: "created", response: CREATED, at: 1000 },
      { type: "publishFailed", code: "not_found" },
    );
    expect(failed).toMatchObject({ step: "failed", problem: "failed", created: null });
  });

  it("goes back to the details from a failure, showing what to fix", () => {
    const failed = run(publishing(), { type: "publishFailed", code: "invalid_whatsapp" });
    expect(run(failed, { type: "backToDetails" })).toEqual({
      step: "details",
      fields: FIELDS,
      draft: DRAFT,
      showProblems: true,
    });
  });

  it("records again with the name and place kept, but never in the middle of publishing", () => {
    expect(run(atDetails(), { type: "recordAgain" })).toEqual({
      step: "record",
      fields: FIELDS,
      problem: null,
    });
    const busy = publishing();
    expect(run(busy, { type: "recordAgain" })).toBe(busy);
    const done = run(busy, { type: "published", published: PUBLISHED });
    expect(run(done, { type: "recordAgain" })).toEqual({ step: "record", fields: FIELDS, problem: null });
  });

  it("ignores an action that does not belong to the current step", () => {
    const record = initialMakerState(FIELDS);
    const actions: MakerAction[] = [
      { type: "fixLine", id: 0, text: "x" },
      { type: "toDetails" },
      { type: "backToCheck" },
      { type: "edit", field: "place", value: "Dalma" },
      { type: "agree" },
      { type: "phase", phase: "done" },
      { type: "created", response: CREATED, at: 1 },
      { type: "uploaded" },
      { type: "published", published: PUBLISHED },
      { type: "publishFailed", code: "network" },
      { type: "retry", at: 1 },
      { type: "backToDetails" },
    ];
    for (const action of actions) expect(makerReducer(record, action)).toBe(record);
    const check: MakerState = { step: "check", fields: FIELDS, draft: DRAFT };
    expect(makerReducer(check, { type: "drafted", result: { ok: true, draft: DRAFT } })).toBe(check);
    expect(makerReducer(check, { type: "recordFailed", problem: "failed" })).toBe(check);
  });

  it("names each microphone failure the person can act on", () => {
    const expected: Record<LiveErrorCode, RecordProblem> = {
      permission_denied: "mic_blocked",
      microphone_busy: "mic_busy",
      no_microphone: "mic_missing",
      insecure_context: "cannot_record",
      unsupported: "cannot_record",
      audio_failed: "failed",
      clip_unreadable: "failed",
      no_service: "failed",
    };
    for (const [code, problem] of Object.entries(expected)) {
      expect(recordProblemOfLive(code as LiveErrorCode)).toBe(problem);
    }
    expect(recordProblemOfLive(null)).toBe("failed");
  });

  it("words every publishing failure", () => {
    const expected: Record<ClientErrorCode, string> = {
      network: "network",
      upload_failed: "network",
      cards_full: "cards_full",
      rate_limited: "rate_limited",
      cards_unavailable: "unavailable",
      audio_invalid: "audio_invalid",
      audio_missing: "failed",
      storage_failed: "failed",
      database_failed: "failed",
      unexpected: "failed",
      not_found: "failed",
      invalid_request: "failed",
      consent_required: "failed",
      invalid_whatsapp: "failed",
      request_too_large: "failed",
    };
    for (const [code, problem] of Object.entries(expected)) {
      expect(publishProblemOf(code as ClientErrorCode)).toBe(problem);
    }
  });
});
