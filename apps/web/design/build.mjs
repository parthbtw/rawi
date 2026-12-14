// Writes the files generated from design/tokens.ts:
//   app/design-tokens.css      CSS custom properties and type classes
//   ../../docs/design/tokens.json  the same values for the design docs
// Run with: pnpm --filter @rawi/web design:build (Node 22.18 or newer).
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderCss, renderJson } from "./css.ts";
import { tokens } from "./tokens.ts";

const here = dirname(fileURLToPath(import.meta.url));
const cssPath = join(here, "..", "app", "design-tokens.css");
const jsonPath = join(here, "..", "..", "..", "docs", "design", "tokens.json");

writeFileSync(cssPath, renderCss(tokens));
writeFileSync(jsonPath, renderJson(tokens));
console.log(`wrote ${cssPath}`);
console.log(`wrote ${jsonPath}`);
