import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  GO_NO_GO,
  HERITAGE,
  LATIN_LETTERS,
  RAWI,
  RESULTS_V3,
  SECOND_REFERENCE,
  TEST_SETS,
  type TestSetId,
  VERSION_0,
} from "@/lib/study/benchmark";
import draw from "@/lib/study/draw.json";
import { GENERAL_MODEL, RAWI_MODEL } from "@/lib/study/settings";

// The results page must show the numbers of docs/benchmark.md exactly. This
// reads the published page and compares every number the app copies.
const markdown = readFileSync(join(__dirname, "..", "..", "..", "..", "docs", "benchmark.md"), "utf8");
const prose = markdown.replace(/\s+/g, " ");

function block(name: string): string {
  const start = markdown.indexOf(`<!-- ${name}:start -->`);
  const end = markdown.indexOf(`<!-- ${name}:end -->`);
  expect(start, name).toBeGreaterThan(-1);
  return markdown.slice(start, end);
}

function tableRows(text: string, header: string): string[][] {
  const lines = text.split("\n");
  const first = lines.findIndex((line) => line.trim() === header);
  expect(first, header).toBeGreaterThan(-1);
  const rows: string[][] = [];
  for (const line of lines.slice(first + 2)) {
    if (!line.startsWith("|")) break;
    rows.push(line.split("|").slice(1, -1).map((cell) => cell.trim()));
  }
  return rows;
}

const setIdOf = (name: string): TestSetId => {
  const id = (Object.keys(TEST_SETS) as TestSetId[]).find((key) => TEST_SETS[key].name === name);
  expect(id, name).toBeDefined();
  return id as TestSetId;
};

describe("the numbers of the results page", () => {
  const v3 = block("results-v3");

  it("are the table under metric version 3, row by row and in its order", () => {
    const rows = tableRows(
      v3,
      "| Model | Test set | WER % | WER % plain | CER % | Distinctive heritage terms | Clips |",
    );
    expect(
      rows.map(([model, set, wer, werPlain, cer, heritage, clips]) => ({
        model,
        set: setIdOf(set),
        wer,
        werPlain,
        cer,
        heritage,
        clips: Number(clips),
      })),
    ).toEqual(RESULTS_V3);
  });

  it("are the rows against Mixat's second reference, with Rawi's higher CER", () => {
    const rows = tableRows(v3, "| Model | Test set | Reference | WER % | CER % |");
    expect(rows.map(([model, , , wer, cer]) => ({ model, wer, cer }))).toEqual(SECOND_REFERENCE);
    const rawi = SECOND_REFERENCE.find((row) => row.model === RAWI);
    const version0 = SECOND_REFERENCE.find((row) => row.model === VERSION_0);
    expect([rawi?.cer, version0?.cer]).toEqual(["9.2", "8.4"]);
  });

  it("are the result of the final test scoring, before rounding", () => {
    const rows = tableRows(markdown, "| Test set | Version 0 | Fine-tuned winner | Lower |");
    const cell = (value: string, errors: number, words: number) =>
      `${value} (${errors.toLocaleString("en-US")} errors in ${words.toLocaleString("en-US")} words)`;
    const { mixat, casablanca } = GO_NO_GO;
    expect(rows).toEqual([
      ["Mixat test", cell(mixat.version0, mixat.version0Errors, mixat.words), cell(mixat.rawi, mixat.rawiErrors, mixat.words), "Yes"],
      [
        "Casablanca Emirati test",
        cell(casablanca.version0, casablanca.version0Errors, casablanca.words),
        cell(casablanca.rawi, casablanca.rawiErrors, casablanca.words),
        "Yes",
      ],
    ]);
    expect(prose).toContain("Fixed on 12 December 2026, before any fine-tuned model was scored on a test set");
    expect(prose).toContain("The final test scoring was run once, on 13 December 2026");
  });

  it("are the reason for the higher CER, as written there", () => {
    const n = (value: number) => value.toLocaleString("en-US");
    const L = LATIN_LETTERS;
    expect(prose).toContain(`the first reference holds ${n(L.words)} words in Latin letters, in ${L.clips} of the 1,585 clips`);
    expect(prose).toContain(`The winner writes ${n(L.rawiInLatin)} of the ${n(L.words)} in Latin letters`);
    expect(prose).toContain(`Version 0 wrote ${n(L.version0InLatin)} of them that way`);
    expect(prose).toContain(`CER against the second reference is ${L.cerSecond.rawi} against ${L.cerSecond.version0} for version 0`);
    expect(prose).toContain(`against the first reference it is ${L.cerFirst.rawi} against ${L.cerFirst.version0}`);
    expect(prose).toContain(`In the other ${L.otherClips} clips`);
    expect(prose).toContain(`${L.cerOther.rawi} against ${L.cerOther.version0}`);
  });

  it("are the heritage numbers before and after, on synthetic speech", () => {
    expect(prose).toContain(`Version 0 wrote ${HERITAGE.version0} of the ${HERITAGE.terms} distinctive heritage terms said in the ${HERITAGE.clips} clips`);
    expect(prose).toContain(`The fine-tuned winner wrote ${HERITAGE.rawi} of the ${HERITAGE.terms}`);
    expect(prose).toContain(`with ${HERITAGE.rawiErrors} word errors in ${n(HERITAGE.words)} words`);
    expect(prose).toContain(`It trained on ${HERITAGE.trainingClips} synthetic clips: ${HERITAGE.trainingSentences} sentences`);
    expect(prose).toContain("The heritage test set is synthetic speech.");
    expect(TEST_SETS.heritage.clips).toBe(HERITAGE.clips);
  });

  it("name the study's two models as the tables do", () => {
    expect(RAWI_MODEL.label).toBe(RAWI);
    const general = RESULTS_V3.find((row) => row.model === GENERAL_MODEL.label && row.set === "mixat");
    expect(general?.wer).toBe(GENERAL_MODEL.mixatWer);
    expect(RESULTS_V3.find((row) => row.model === RAWI && row.set === "mixat")?.wer).toBe(RAWI_MODEL.mixatWer);
  });
});

function n(value: number): string {
  return value.toLocaleString("en-US");
}

describe("the study clips on the benchmark page", () => {
  // Rule 6 of CLAUDE.md: a test clip chosen for playback is listed under
  // "Playback clips", so the study's draw is listed there too. The bake-off
  // names a clip mixat_test-NNNNN where the app writes mixat-test-NNNNN.
  const section = markdown.slice(markdown.indexOf("## Playback clips"), markdown.indexOf("## Raw transcripts"));
  const listed = (clip: string) => `\`${clip.replace("mixat-test-", "mixat_test-")}\``;
  const rowOf = (clip: string) => String(draw.ranked.find((entry) => entry.clip === clip)?.row);

  it("lists the ten study clips with their rows, pending Parth's choice", () => {
    const rows = tableRows(section, "| Clip | Row | Seconds | Where it is played |");
    expect(rows.map(([clip, row]) => [clip, row])).toEqual(draw.chosen.map((clip) => [listed(clip), rowOf(clip)]));
    for (const row of rows) expect(row[3]).toBe("Listener study, pending Parth's choice");
  });

  it("lists the two reserves and the two clips passed over among the clips not played", () => {
    const rows = tableRows(section, "| Clip | Row | Why it is not played |");
    const notPlayed = [...draw.reserves, ...draw.passedOver.map((entry) => entry.clip)];
    expect(notPlayed).toHaveLength(4);
    for (const clip of notPlayed) {
      expect(rows.some(([name, row]) => name === listed(clip) && row === rowOf(clip)), clip).toBe(true);
    }
  });
});
