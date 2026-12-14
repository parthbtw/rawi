import { patternSvg, type WovenPattern } from "@/lib/voicecard/pattern";
import styles from "./PatternArt.module.css";

/**
 * The card's woven pattern. The SVG is written by patternSvg() from the
 * pattern's numbers alone, with no text from the card in it.
 */
export function PatternArt({ pattern }: { pattern: WovenPattern }) {
  return <span className={styles.art} dangerouslySetInnerHTML={{ __html: patternSvg(pattern) }} />;
}
