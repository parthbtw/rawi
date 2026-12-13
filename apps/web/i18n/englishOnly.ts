// Pages whose text is still English only. They keep lang="en" and a left to
// right layout whatever language the visitor chose, so an Arabic phone never
// sees an English page mirrored. When a screen moves its text into the
// strings files, its thread takes the path off this list in the same PR.
export const ENGLISH_ONLY_PATHS: readonly string[] = [
  "/",
  "/listen/check",
  "/clip",
  "/story",
  "/stage",
  "/study",
  "/results",
];

/** True for a listed path and every path below it; "/" matches only itself. */
export function isEnglishOnly(pathname: string, paths: readonly string[] = ENGLISH_ONLY_PATHS): boolean {
  return paths.some((path) =>
    path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`),
  );
}
