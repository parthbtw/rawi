"use client";

import { type ReactNode, useRef, useState } from "react";
import { Backdrop, type BackdropGradient, type BackdropHandle, Button, Mark, type MarkHandle, type MarkState } from "@/components/ui";
import { color, type as typeStyles } from "@/design/tokens";
import styles from "../Gallery.module.css";
import { Section, Specimen, useDemoVoice } from "./frame";

const SIZES = [14, 22, 48, 96, 148];
const STATES: { state: MarkState; label: string }[] = [
  { state: "folded", label: "Folded: silence" },
  { state: "open", label: "Open: at rest on Welcome" },
  { state: "loading", label: "Loading: opens and folds" },
];
const GROUNDS: { gradient: BackdropGradient; label: string; alive?: boolean; grid?: "dark" | "all" }[] = [
  { gradient: "welcome", label: "welcome, alive, streaks and the fine grid through the fold", alive: true, grid: "dark" },
  { gradient: "homeTop", label: "homeTop" },
  { gradient: "card", label: "card" },
  { gradient: "sheetHeader", label: "sheetHeader" },
  { gradient: "ground", label: "ground" },
];

// Moments of 14 December 2026 in Gulf time (UTC+4). Zayed City that day:
// sunrise 06:59, sunset 17:41, twilight over by 18:05.
const MOMENTS: { label: string; at: Date }[] = [
  { label: "Day, 09:00", at: new Date(Date.UTC(2026, 11, 14, 5, 0)) },
  { label: "Sunrise, 06:59", at: new Date(Date.UTC(2026, 11, 14, 2, 59)) },
  { label: "Sunset, 17:40", at: new Date(Date.UTC(2026, 11, 14, 13, 40)) },
  { label: "Twilight, 17:58", at: new Date(Date.UTC(2026, 11, 14, 13, 58)) },
  { label: "Night, 19:30", at: new Date(Date.UTC(2026, 11, 14, 15, 30)) },
];

function kebab(name: string): string {
  return name.replace(/[A-Z0-9]+/g, (m) => `-${m.toLowerCase()}`);
}

export function MarkSection() {
  const meter = useRef<MarkHandle>(null);
  const meterDark = useRef<MarkHandle>(null);
  const [talking, setTalking] = useState(false);
  const [replay, setReplay] = useState(0);
  useDemoVoice(talking, (rms) => {
    meter.current?.setLoudness(rms);
    meterDark.current?.setLoudness(rms);
  });
  return (
    <Section
      id="mark"
      title="The mark"
      note="One stitch of a woven thread: silence is a flat line, and a voice opens the diamond. Below 32 px the small shape with thicker strokes is used."
    >
      <Specimen label="Sizes on pale ground: 14, 22, 48, 96 and 148 px" wide>
        <div className={styles.row}>
          {SIZES.map((w) => (
            <Mark key={w} width={w} label={`Rawi, ${w} px`} />
          ))}
        </div>
      </Specimen>
      <Specimen label="Sizes on dark ground" ground="dark" wide>
        <div className={styles.row}>
          {SIZES.map((w) => (
            <Mark key={w} width={w} label={`Rawi, ${w} px`} />
          ))}
        </div>
      </Specimen>
      {STATES.map(({ state, label }) => (
        <Specimen key={state} label={label}>
          <Mark width={96} state={state} decorative />
        </Specimen>
      ))}
      <Specimen label="Enter and leave (Welcome arriving and going)">
        <div className={styles.column}>
          <Mark key={`enter-${replay}`} width={96} state={replay % 2 === 0 ? "enter" : "leave"} decorative />
          <Button variant="textDark" onClick={() => setReplay((n) => n + 1)}>
            {replay % 2 === 0 ? "Play leave" : "Play enter"}
          </Button>
        </div>
      </Specimen>
      <Specimen label="Voice meter: the angle follows loudness">
        <div className={styles.column}>
          <Mark width={96} state="meter" decorative ref={meter} />
          <Button variant="textDark" onClick={() => setTalking((on) => !on)}>
            {talking ? "Stop the demo voice" : "Start a demo voice (silent)"}
          </Button>
        </div>
      </Specimen>
      <Specimen label="Voice meter on dark ground" ground="dark">
        <Mark width={96} state="meter" decorative ref={meterDark} />
      </Specimen>
    </Section>
  );
}

export function ColourSection() {
  return (
    <Section
      id="colours"
      title="Colours"
      note="Every colour comes from design/tokens.ts. The usage line says where it belongs."
      gridClassName={styles.colours}
    >
      {Object.entries(color).map(([name, token]) => (
        <Specimen key={name} label={`${name} ${token.value}: ${token.usage}`}>
          <span className={styles.swatch} style={{ background: `var(--color-${kebab(name)})` }} />
        </Specimen>
      ))}
    </Section>
  );
}

export function TypeSection() {
  return (
    <Section id="type" title="Type" note="Albert Sans for Latin text, Readex Pro for Arabic, the phone's own Urdu face for Urdu. Arabic never gets extra letter spacing.">
      {Object.keys(typeStyles).map((name) => (
        <Specimen key={name} label={`.type-${kebab(name)}`} wide>
          <div className={styles.typeRow}>
            <span className={`type-${kebab(name)}`} lang="en" dir="ltr">
              Al Dhafra 2026
            </span>
            <span className={`type-${kebab(name)}`} lang="ar" dir="rtl">
              مهرجان الظفرة 2026
            </span>
          </div>
        </Specimen>
      ))}
    </Section>
  );
}

/**
 * A ground in a short box, or, for the welcome gradient (whose fold is set in
 * points above the bottom edge), a 390 by 844 point phone screen at half size.
 */
function GroundBox({ phone = false, children }: { phone?: boolean; children: ReactNode }) {
  if (!phone) return <div className={styles.groundBox}>{children}</div>;
  return (
    <div className={styles.phoneGround}>
      <div className={styles.phoneScreen}>{children}</div>
    </div>
  );
}

export function GroundSection() {
  const alive = useRef<BackdropHandle>(null);
  const [talking, setTalking] = useState(false);
  useDemoVoice(talking, (rms) => alive.current?.setLoudness(rms));
  return (
    <Section id="grounds" title="Grounds" note="Gradients, grain and grid lines. On Listen and Majlis the ground drifts, and it swells and brightens with the speaker's loudness. A ground can follow the time of day in Al Dhafra: warm light at sunrise and sunset, deep blue at night.">
      {GROUNDS.map(({ gradient, label, alive: isAlive, grid }) => (
        <Specimen key={gradient} label={label}>
          <GroundBox phone={gradient === "welcome"}>
            <Backdrop gradient={gradient} alive={isAlive} grid={grid ?? false} ref={isAlive ? alive : undefined} />
          </GroundBox>
        </Specimen>
      ))}
      <Specimen label="Loudness on the living ground">
        <Button variant="textDark" onClick={() => setTalking((on) => !on)}>
          {talking ? "Stop the demo voice" : "Start a demo voice (silent)"}
        </Button>
      </Specimen>
      {MOMENTS.map(({ label, at }) => (
        <Specimen key={label} label={`Time of day in Al Dhafra: ${label}`}>
          <GroundBox phone>
            <Backdrop gradient="welcome" grid="dark" daylight={at} />
          </GroundBox>
        </Specimen>
      ))}
      <Specimen label="Time of day in Al Dhafra: now, following the clock">
        <GroundBox phone>
          <Backdrop gradient="welcome" grid="dark" daylight />
        </GroundBox>
      </Specimen>
    </Section>
  );
}
