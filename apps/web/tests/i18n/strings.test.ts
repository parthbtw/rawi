import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ar, reviewedByNativeReader } from "@/i18n/strings.ar";
import { en } from "@/i18n/strings.en";

type Tree = { readonly [key: string]: string | Tree };

const PLURAL_KEYS = new Set(["zero", "one", "two", "few", "many", "other"]);
const isPlural = (node: Tree) => "other" in node && Object.keys(node).every((key) => PLURAL_KEYS.has(key));

/** Every string in a tree, by its dotted key; plural forms keep their form name. */
function leaves(node: Tree, path: string[] = []): Map<string, string> {
  const found = new Map<string, string>();
  for (const [key, value] of Object.entries(node)) {
    const here = [...path, key];
    if (typeof value === "string") found.set(here.join("."), value);
    else for (const [k, v] of leaves(value, here)) found.set(k, v);
  }
  return found;
}

/** Groups of the tree: plural groups by key, other groups by key. */
function groups(node: Tree, path: string[] = [], out = new Map<string, Tree>()): Map<string, Tree> {
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === "string") continue;
    out.set([...path, key].join("."), value);
    groups(value, [...path, key], out);
  }
  return out;
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const EM_DASH = String.fromCodePoint(0x2014);
const EN_DASH = String.fromCodePoint(0x2013);
const ARABIC_LETTER = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

describe("interface strings", () => {
  const enGroups = groups(en as unknown as Tree);
  const arGroups = groups(ar as unknown as Tree);

  it("have the same groups in English and Arabic", () => {
    expect([...arGroups.keys()].filter((key) => !isPlural(arGroups.get(key) as Tree)).sort()).toEqual(
      [...enGroups.keys()].filter((key) => !isPlural(enGroups.get(key) as Tree)).sort(),
    );
  });

  it("have an Arabic string for every English string", () => {
    const arLeaves = leaves(ar as unknown as Tree);
    for (const [key, group] of enGroups) {
      if (isPlural(group)) {
        const arGroup = arGroups.get(key);
        expect(arGroup && isPlural(arGroup), key).toBe(true);
      }
    }
    for (const key of leaves(en as unknown as Tree).keys()) {
      const parent = key.split(".").slice(0, -1).join(".");
      const group = enGroups.get(parent);
      if (group && isPlural(group)) continue;
      expect(arLeaves.has(key), key).toBe(true);
    }
  });

  it("fill the same placeholders in both languages", () => {
    const arLeaves = leaves(ar as unknown as Tree);
    for (const [key, text] of leaves(en as unknown as Tree)) {
      const parent = key.split(".").slice(0, -1).join(".");
      const group = enGroups.get(parent);
      if (group && isPlural(group)) {
        // Arabic plural forms may leave {n} out ("one word"), but never add others.
        const allowed = new Set(placeholders(group.other as string));
        for (const form of Object.values(arGroups.get(parent) as Tree)) {
          for (const name of placeholders(form as string)) expect(allowed.has(name), `${parent} ${name}`).toBe(true);
        }
        continue;
      }
      expect(placeholders(arLeaves.get(key) ?? ""), key).toEqual(placeholders(text));
    }
  });

  it("use no em or en dashes", () => {
    for (const [key, text] of [...leaves(en as unknown as Tree), ...leaves(ar as unknown as Tree)]) {
      expect(text.includes(EM_DASH) || text.includes(EN_DASH), key).toBe(false);
    }
  });

  it("write Arabic text in Arabic, with Western digits", () => {
    const allowedLatin = new Set(["app.name"]);
    for (const [key, text] of leaves(ar as unknown as Tree)) {
      if (allowedLatin.has(key) || /^(sampleTitles|passport\.publishers)\./.test(key)) continue;
      // Language names in their own script and brand names are fine; the rest is Arabic.
      if (/^[\p{Script=Latin}\p{Script=Devanagari}\s.,]+$/u.test(text) && text.length < 12) continue;
      expect(ARABIC_LETTER.test(text), key).toBe(true);
      expect(/[٠-٩۰-۹]/.test(text), `${key} uses Arabic-Indic digits`).toBe(false);
    }
  });

  it("name the passport badge with the number it shows, in every form", () => {
    // The badge shows only the number, so its name must hold it (WCAG 2.5.3,
    // label in name): a form either fills in {n} or writes its own digit.
    const digitOf: Record<string, string> = { zero: "0", one: "1", two: "2" };
    for (const forms of [en.passport.counterLabel, ar.passport.counterLabel] as Tree[]) {
      for (const [form, text] of Object.entries(forms)) {
        const named = typeof text === "string" && (text.includes("{n}") || text.includes(digitOf[form] ?? "{n}"));
        expect(named, `${form}: ${String(text)}`).toBe(true);
      }
    }
  });

  it("stay marked as not yet checked by a native reader", () => {
    expect(reviewedByNativeReader).toBe(false);
    expect(readFileSync(join(__dirname, "..", "..", "i18n", "strings.ar.ts"), "utf8")).toContain(
      "NOT YET CHECKED BY A NATIVE READER",
    );
  });
});

describe("shared components", () => {
  const uiDir = join(__dirname, "..", "..", "components", "ui");

  it("hold no Arabic text of their own: all of it lives in i18n/strings.ar.ts", () => {
    for (const name of readdirSync(uiDir)) {
      const path = join(uiDir, name);
      if (!statSync(path).isFile()) continue;
      expect(ARABIC_LETTER.test(readFileSync(path, "utf8")), name).toBe(false);
    }
  });
});
