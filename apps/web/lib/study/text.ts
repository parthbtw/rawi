// Small helpers for the study and results screens' text.

/** Fills {name} placeholders in an interface string. Unknown names stay as they are. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match: string, key: string) => (key in values ? String(values[key]) : match));
}

/** The five digits of a clip's row, such as 01191 for mixat-test-01191. */
export function clipNumber(clip: string): string {
  return clip.replace(/^mixat-test-/, "");
}
