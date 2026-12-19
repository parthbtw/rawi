// Scene 8, 2:40 to 2:56. Everything else the app does, one screen every half
// bar, then the same app in Arabic. Every screen is a capture of the live app:
// a still, or a stretch of a real time take shown frame for frame at its true
// speed from the moment its name lands.
import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { H, W, clamp01, curves, lerp, prog, useT } from "../kit/core";
import { Grain } from "../kit/Ground";
import { Phone, SCREEN_H, SCREEN_W, restTurn } from "../kit/Phone";
import { Take } from "../kit/Take";
import { ThreadLine } from "../kit/Thread";
import { Headline } from "../kit/Type";
import { color, font, gradient } from "../kit/tokens";

/**
 * What the phone shows: a still from public/captures/stills, or frames `first`
 * to `last` of a take in public/captures/takes/<take> (the capture's own frame
 * numbers, 60 a second). A take starts on its first frame at the moment the
 * screen appears, or at the scene second `at` when that is given.
 */
type Shown = { still: string } | { take: string; first: number; last: number; at?: number };

// The takes are cut from /mnt/project-files/film/captures/motion with
//   python3 scripts/take.py <capture>.mp4 <take> <first>-<last>
//   s8-card    e-card-stall-open-turn-en-2x     690-790   the card turns to its code (tap at 11.854 s)
//   s8-story   e-story-to-passport-en-2x        505-615   the story's second line, its heritage word is collected
//   s8-poster  e-card-stall-poster-en-2x        620-700   the poster page, a finger scrolls it to its end
//   s8-phrase  e-home-phrase-word-page-en-2x    500-700   Home with the phrase of the day; it is tapped (9.288 s) and its word page opens
//   s8-clip    g-clip-saved-sample-en-2x        150-260   Clip: a finger scrolls down to the saved stories
//   s8-search  g-search-typed-bisht-en-2x       170-320   Search: "bisht" is typed one key at a time (the t lands on 252)
//   s8-places  g-home-places-scroll-en-2x       140-230   Home: a finger taps the Places tab
// To move a name from a still to a clip, change its one line here.
const ITEMS: Array<{ name: string; shown: Shown }> = [
  { name: "Voice card", shown: { take: "s8-card", first: 708, last: 767 } },
  { name: "Clip", shown: { take: "s8-clip", first: 176, last: 235 } },
  { name: "Stories", shown: { take: "s8-story", first: 534, last: 593 } },
  { name: "Search", shown: { take: "s8-search", first: 214, last: 273 } },
  { name: "Places", shown: { take: "s8-places", first: 150, last: 209 } },
  { name: "Posters", shown: { take: "s8-poster", first: 628, last: 687 } },
  { name: "Phrase of the day", shown: { take: "s8-phrase", first: 515, last: 634 } },
];
// After the wall: the app's own language switch, in one real take, from Home in
// English to Home in Arabic. A finger taps More in the pill (take 2.916 s), then the
// Arabic side of the app language switch (4.364 s), then Home (6.330 s).
//   s8-switch  g-language-switch-home-more-home-2x  130-610
const SWITCH_FIRST = 142;

// The last name stays up for four beats, so that it can be read twice; the wall leaves on the music's turn at 2:48.
const WALL_OUT = 8.0;
// The line starts as the app flips to Arabic (2:50.5) and its last word lands on the music's hit at 2:51.0.
const LINE_AT = 10.5;
/** The switch take starts on its frame SWITCH_FIRST as the wall leaves, and plays unbroken to its end. */
const SWITCH: Shown = { take: "s8-switch", first: SWITCH_FIRST, last: 610, at: WALL_OUT };
/** Scene second of a moment of the switch take, given in seconds of the take. */
export const s8SwitchAt = (takeSecond: number) => WALL_OUT + takeSecond - SWITCH_FIRST / 60;
export const S8_THREAD_Y = 760;

const SPINE_X = 96;
const PILL_X = 152;
const PILL_Y0 = 96;
const PITCH = 126;
const PILL_H = 100;

/** One screen of the app. `since` is the scene second at which it appeared. */
const Screen: React.FC<{ shown: Shown; since: number }> = ({ shown, since }) =>
  "still" in shown ? (
    <Img src={staticFile(`captures/stills/${shown.still}`)} style={{ width: SCREEN_W, height: SCREEN_H, display: "block" }} />
  ) : (
    <Take dir={shown.take} first={shown.first} last={shown.last} at={shown.at ?? since} />
  );

export const Scene8: React.FC = () => {
  const t = useT();
  const beat = Math.min(ITEMS.length - 1, Math.max(0, Math.floor(t)));
  const wallOut = prog(t, WALL_OUT, 0.5, curves.whip);

  // The phone nods to each new screen, then comes closer while the app is switched to Arabic.
  const sinceBeat = t < WALL_OUT ? t - beat : t - WALL_OUT;
  const nod = 1 - prog(sinceBeat, 0, 0.55, curves.settle);
  const side = beat % 2 === 0 ? 1 : -1;
  const closer = prog(t, WALL_OUT, 1.0, curves.glide);
  const ppp = lerp(1.14, 1.5, closer) * (1 + 0.035 * nod * (t < WALL_OUT ? 1 : 0)) + 0.05 * clamp01((t - LINE_AT) / 5);
  // At rest the phone keeps a few degrees of turn.
  const rest = restTurn(t, 1, 2);
  const turnY = rest.turnY + (t < WALL_OUT ? 13 * nod * side : 0);
  const ay = lerp(SCREEN_H / 2, 300, closer);
  const shown = t < WALL_OUT ? ITEMS[beat].shown : SWITCH;
  // The second at which the screen that is on now appeared: its name landed, or the wall left.
  const since = t < WALL_OUT ? beat : WALL_OUT;

  // The thread: a spine down the left that every name hangs from. As the wall leaves, the thread
  // comes back in from the same edge and lies down where the last words will stand.
  const spine = prog(t, -0.1, 0.6, curves.glide);
  const under = prog(t, WALL_OUT - 0.1, 0.9, curves.glide);

  return (
    <AbsoluteFill style={{ backgroundImage: gradient.miniCard, backgroundColor: "#010038", opacity: prog(t, -0.5, 0.5, curves.linear) }}>
      <Grain kind="dark" />

      <div style={{ position: "absolute", inset: 0, transform: `translateX(${-wallOut * 1100}px)`, opacity: wallOut < 1 ? 1 : 0 }}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
          <ThreadLine d={`M${SPINE_X} -10V${H + 10}`} sw={10} color={color.white} drawn={spine} />
          {ITEMS.map((item, i) => {
            const k = prog(t, i, 0.3, curves.standard);
            const y = PILL_Y0 + i * PITCH + PILL_H / 2;
            return k > 0 ? <rect key={item.name} x={SPINE_X} y={y - 5} width={(PILL_X - SPINE_X) * k} height={10} fill={color.white} /> : null;
          })}
        </svg>
        {ITEMS.map((item, i) => {
          if (t < i) return null;
          const k = prog(t, i, 0.36, curves.whip);
          const now = i === beat && t < WALL_OUT;
          const fill = now ? 1 - prog(t, i + 0.82, 0.18, curves.linear) * 0 : 0;
          return (
            <div
              key={item.name}
              style={{
                position: "absolute",
                left: PILL_X,
                top: PILL_Y0 + i * PITCH,
                height: PILL_H,
                padding: "0 46px",
                borderRadius: PILL_H / 2,
                display: "flex",
                alignItems: "center",
                fontFamily: font.latin,
                fontSize: 54,
                fontWeight: 600,
                letterSpacing: "-0.02em",
                whiteSpace: "nowrap",
                color: fill > 0.5 ? color.black : color.white,
                background: fill > 0.5 ? color.white : "rgba(255,255,255,0)",
                boxShadow: "inset 0 0 0 3px #FFFFFF",
                opacity: clamp01((t - i) / 0.12),
                transform: `translateX(${(1 - k) * -150}px)`,
              }}
            >
              {item.name}
            </div>
          );
        })}
      </div>

      <Phone x={1430} y={556} ay={ay} ppp={ppp} turnY={turnY} turnX={rest.turnX + (t < WALL_OUT ? 3 * nod : 0)} on="dark">
        <Screen shown={shown} since={since} />
      </Phone>

      {/* The last line */}
      <div style={{ position: "absolute", left: 128, top: 430 }}>
        <Headline at={LINE_AT} gap={0.5 / 6} size={112} color={color.white} accent={color.cyan} lines={[["And", "it", "all", "works"], ["in", { w: "Arabic", accent: true }, "too."]]} />
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
        <ThreadLine d={`M0 ${S8_THREAD_Y}H1010`} sw={10} color={color.white} drawn={under} />
      </svg>
    </AbsoluteFill>
  );
};
