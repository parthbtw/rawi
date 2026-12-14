import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Vercel's free plan allows 100 deployments a day for the whole account, and
// a preview for every push to a thread's branch used them all up on
// 14 December 2026. vercel.json now lets only two kinds of branch deploy by
// themselves: main, on every merge, and branches named preview-something,
// pushed on purpose when a screen is ready to be looked at.
const config = JSON.parse(readFileSync(join(__dirname, "..", "vercel.json"), "utf8"));
const rules: Record<string, boolean> = config.git.deploymentEnabled;

// Vercel matches branch names against the rules with minimatch. The web app
// does not depend on it directly, so the test borrows the copy ESLint uses.
const require = createRequire(import.meta.url);
const { minimatch } = createRequire(require.resolve("eslint/package.json"))("minimatch") as {
  minimatch: (name: string, pattern: string) => boolean;
};

/**
 * Vercel's rule: a push deploys when at least one rule that matches its
 * branch is true. A branch that no rule matches deploys too.
 */
function deploys(branch: string): boolean {
  const matching = Object.entries(rules).filter(([pattern]) => minimatch(branch, pattern));
  return matching.length === 0 || matching.some(([, on]) => on);
}

describe("vercel.json", () => {
  it("turns every branch off, then main and the preview- branches back on", () => {
    expect(config.git).toEqual({
      deploymentEnabled: { "**": false, main: true, "preview-*": true, "preview-*/**": true },
    });
  });

  it("deploys every merge to main", () => {
    expect(deploys("main")).toBe(true);
  });

  it.each([
    "claude/project-thread-fu16pz",
    "claude/project-thread-0jlhfv",
    "claude/project-thread-7gemfp-listen",
    "claude/thread2-azure-region",
    "claude/one/two/three",
    "mainline",
    "previewhome",
    "feature",
  ])("makes no deployment for a push to %s", (branch) => {
    expect(deploys(branch)).toBe(false);
  });

  it.each(["preview-home", "preview-listen-screen", "preview-b/home"])("deploys a push to %s", (branch) => {
    expect(deploys(branch)).toBe(true);
  });

  it("reaches names with a slash only through the double star", () => {
    // A single star stops at a slash, so "*" alone would leave every
    // claude/ branch deploying.
    expect(minimatch("claude/project-thread-fu16pz", "*")).toBe(false);
    expect(minimatch("claude/project-thread-fu16pz", "**")).toBe(true);
  });

  it("changes no build setting", () => {
    expect(Object.keys(config).sort()).toEqual(["$schema", "git"]);
  });
});
