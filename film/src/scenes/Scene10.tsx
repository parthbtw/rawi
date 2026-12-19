// Scene 10, 3:24 to 3:42. Who gains, in three portraits strung on the one thread.
// A Voice card, the stall's printed poster and a visitor's phone, each a real
// capture of the app. The thread passes through the card's woven band, the
// first row of the poster's code and the line under the visitor's words. The
// camera travels along it from one to the next, then steps back until all
// three hang on it, and they lift away.
import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { H, Move, W, curves, lerp, prog, track, useT } from "../kit/core";
import { WelcomeGround } from "../kit/Ground";
import { Phone, restTurn } from "../kit/Phone";
import { Shot } from "../kit/Take";
import { ThreadLine, humPath, ring } from "../kit/Thread";
import { Headline, Label } from "../kit/Type";
import { color } from "../kit/tokens";
import { scenes } from "../timeline";
import qr from "../data/qr-stall.json";

export const S10_THREAD_Y = 440;
export const S10_SW = 10;
const TY = S10_THREAD_Y;

// Where the three stand along the thread. In a close view each is right of the middle.
const X = [1380, 3140, 4900];
const SIDE = 420;
// The Voice card, cut from its capture (scripts/crops.py). The thread meets the middle of its band.
const CARD_H = 700;
const CARD_W = Math.round((CARD_H * 792) / 986);
const CARD_ROW = Math.round(0.531 * CARD_H);
// The printable poster. The thread meets the first row of its code.
const POSTER_H = 800;
const POSTER_W = Math.round((POSTER_H * qr.image[0]) / qr.image[1]);
const POSTER_ROW = Math.round(((qr.box[1] + (qr.box[3] - qr.box[1]) / qr.n / 2) / qr.image[1]) * POSTER_H);
// The visitor's phone. The thread meets the line under the heritage words (points from the top of the screen).
const PHONE_PPP = 1.05;
const PHONE_ROW = 176;

// The camera leaves for the next portrait one second before its line, and lands on the beat.
const LINE_AT = [0.5, 6.0, 12.0];
const LINE_OUT = [4.7, 10.7, 15.2];
// The step back lands on the beat at 3:41.
const BACK = 15.5;
const LIFT = 17.2;
// For the last beat the card and the phone slide along the thread to the poster, so the three hang
// together when the thread rings at 3:41.0; then they lift away together.
const GATHER_AT = BACK + 0.7;
const GATHER = 0.8;
const GATHER_GAP = 1000;

// The camera: [the place on the thread that is in the middle of the picture, how close].
const START = [X[0] - SIDE - 14, 1];
const MOVES: Move[] = [
  { at: -0.5, dur: 5.5, to: [X[0] - SIDE + 14, 1.03], ease: curves.linear },
  { at: 5.0, dur: 1.0, to: [X[1] - SIDE - 12, 1] },
  { at: 6.0, dur: 5.0, to: [X[1] - SIDE + 12, 1.03], ease: curves.linear },
  { at: 11.0, dur: 1.0, to: [X[2] - SIDE - 10, 1] },
  { at: 12.0, dur: 3.5, to: [X[2] - SIDE + 10, 1.025], ease: curves.linear },
  { at: BACK, dur: 1.5, to: [X[1], 0.4] },
  { at: BACK + 1.5, dur: 1.0, to: [X[1], 0.394], ease: curves.linear },
];
/** How far the light on the ground has travelled when the scene ends; scene 11 starts from here. */
const PARALLAX = 0.04;
const glideAt = (t: number, cam: number) => -20 * t - PARALLAX * (cam - START[0]);
export const S10_END_GLIDE = glideAt(scenes.s10.end - scenes.s10.start, X[1]);

const LINES: Array<{ top: string[]; bottom: string[]; last: string }> = [
  { top: ["The", "storyteller"], bottom: ["is"], last: "heard." },
  { top: ["The", "stall"], bottom: ["is"], last: "understood." },
  { top: ["The", "visitor"], bottom: [], last: "belongs." },
];

/** Something that hangs on the thread swings a little when the camera stops at it. */
const sway = (t: number, at: number, size = 1.1) => (t < at ? 0 : size * Math.exp(-(t - at) * 2.2) * Math.sin((t - at) * 5.2));

export const Scene10: React.FC = () => {
  const t = useT();
  const [cam, zoom] = track(t, START, MOVES);
  const lift = prog(t, LIFT, 0.7, curves.leave);
  const gather = prog(t, GATHER_AT, GATHER, curves.glide);
  const cardX = lerp(X[0], X[1] - GATHER_GAP, gather);
  const phoneX = lerp(X[2], X[1] + GATHER_GAP, gather);
  const rung = BACK + 1.5;
  const hum = ring(t, [[LINE_AT[0], 5], [LINE_AT[1], 5], [LINE_AT[2], 5], [BACK + 1.5, 4]], 1.2, 0.8);

  // The card turns slowly towards the camera; light crosses it once.
  const cardTurn = lerp(-26, -9, prog(t, -0.5, 5.6, curves.glide));
  const sweep = prog(t, 1.0, 2.8, curves.glide);
  const posterTurn = lerp(13, 5, prog(t, 5.2, 5.6, curves.glide));

  return (
    <AbsoluteFill style={{ opacity: prog(t, -0.5, 0.5, curves.linear) }}>
      <AbsoluteFill>
        <WelcomeGround k={0.8} glide={glideAt(t, cam)} />
      </AbsoluteFill>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
        <ThreadLine d={humPath(-8, W + 8, TY, t + scenes.s10.start, () => hum)} sw={S10_SW} color={color.black} />
      </svg>

      {/* The world along the thread. The camera moves it; the thread itself stays where it is. */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: 0,
          height: 0,
          transformOrigin: "0 0",
          transform: `translate(${W / 2}px, ${TY}px) scale(${zoom}) translate(${-cam}px, ${-TY - lift * 90}px)`,
          opacity: 1 - lift,
        }}
      >
        {/* The storyteller's Voice card */}
        <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, transform: `translate(${cardX}px, ${TY}px)`, perspective: 2400 }}>
          <div
            style={{
              position: "absolute",
              left: -CARD_W / 2,
              top: -CARD_ROW,
              width: CARD_W,
              height: CARD_H,
              transformOrigin: `${CARD_W / 2}px ${CARD_ROW}px`,
              transform: `rotateY(${cardTurn}deg) rotateX(2deg) rotateZ(${sway(t, 0.2, 0.9) + sway(t, rung, 0.8)}deg)`,
              transformStyle: "preserve-3d",
            }}
          >
            <Img src={staticFile("kit/shadow-card.png")} style={{ position: "absolute", left: -140, top: -104, width: CARD_W + 280, height: CARD_H + 280, transform: "translateZ(-70px)" }} />
            <div style={{ position: "absolute", inset: 0, borderRadius: 43, overflow: "hidden" }}>
              <Img src={staticFile("captures/crops/voice-card.png")} style={{ position: "absolute", left: 0, top: 0, width: CARD_W, height: CARD_H }} />
              <div
                style={{
                  position: "absolute",
                  left: -CARD_W,
                  top: 0,
                  width: CARD_W,
                  height: CARD_H,
                  backgroundImage: "linear-gradient(105deg, rgba(255,255,255,0) 20%, rgba(255,255,255,0.15) 50%, rgba(255,255,255,0) 80%)",
                  transform: `translateX(${sweep * 2 * CARD_W}px)`,
                }}
              />
            </div>
          </div>
        </div>

        {/* The stall's poster, as the app prints it */}
        <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, transform: `translate(${X[1]}px, ${TY}px)`, perspective: 2400 }}>
          <div
            style={{
              position: "absolute",
              left: -POSTER_W / 2,
              top: -POSTER_ROW,
              width: POSTER_W,
              height: POSTER_H,
              transformOrigin: `${POSTER_W / 2}px ${POSTER_ROW}px`,
              transform: `rotateY(${posterTurn}deg) rotateX(1.5deg) rotateZ(${-1.2 + sway(t, 6.0) + sway(t, rung, 0.5)}deg)`,
              transformStyle: "preserve-3d",
            }}
          >
            <Img src={staticFile("kit/shadow-paper.png")} style={{ position: "absolute", left: -130, top: -96, width: POSTER_W + 260, height: POSTER_H + 260, transform: "translateZ(-60px)" }} />
            <Img src={staticFile("captures/print/stall-poster.png")} style={{ position: "absolute", left: 0, top: 0, width: POSTER_W, height: POSTER_H, borderRadius: 3 }} />
          </div>
        </div>

        {/* A visitor's phone: the card's page, Arabic with English under it */}
        <Phone x={phoneX} y={TY} ay={PHONE_ROW} ppp={PHONE_PPP} lean={sway(t, 12.0, 0.7) + sway(t, rung, 0.6)} on="light" {...restTurn(t, 1, 4)}>
          <Shot src="en/card-stall-page-scroll-2.png" />
        </Phone>
      </div>

      {/* Each line is tied by the thread: who, above it; what they gain, below it. */}
      {LINES.map((line, i) => (
        <React.Fragment key={i}>
          <div style={{ position: "absolute", left: 128, top: TY - 38 - 131 }}>
            <Headline at={LINE_AT[i]} out={LINE_OUT[i]} size={124} color={color.black} accent={color.blue} lines={[line.top]} />
          </div>
          <div style={{ position: "absolute", left: 128, top: TY + 38 }}>
            <Headline
              at={LINE_AT[i] + 0.3}
              out={LINE_OUT[i]}
              size={124}
              color={color.black}
              accent={color.blue}
              lines={[[...line.bottom, { w: line.last, accent: true }]]}
            />
          </div>
        </React.Fragment>
      ))}

      <Label at={1.0} out={LIFT} style={{ position: "absolute", left: 128, bottom: 70 }}>
        Example cards from the app. Computer voices.
      </Label>
    </AbsoluteFill>
  );
};
