// The app's own font files (apps/web/app/fonts), copied to public/fonts.
// Albert Sans and Readex Pro are under the SIL Open Font License 1.1.
import { loadFont } from "@remotion/fonts";
import { staticFile } from "remotion";

let loading: Promise<void> | null = null;

export const ensureFonts = () => {
  if (!loading) {
    loading = Promise.all([
      loadFont({ family: "Albert Sans", url: staticFile("fonts/AlbertSans-latin.woff2"), weight: "100 900" }),
      loadFont({ family: "Readex Pro", url: staticFile("fonts/ReadexPro-arabic.woff2"), weight: "160 700" }),
    ]).then(() => undefined);
  }
  return loading;
};

ensureFonts();
