// Scene 6, 1:38 to 2:10. The stall story. A pale ground.
// A: the thread draws a phone and the card maker, and the drawing becomes the
//    real screen (the one place in the film where a drawing turns into the app).
// B: the voice becomes the woven band of a Voice card, the card turns to its QR code.
// C: the QR code is drawn square by square and the real printable poster comes out of the thread.
// D: a visitor's phone scans it and reads the card in English.
// The stall is the app's own example: a made up stall with a computer voice,
// and the film says so on screen whenever it is shown.
import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { H, Move, W, curves, lerp, prog, pushAt, track, useT, whipK } from "../kit/core";
import { SkyGround } from "../kit/Ground";
import { Phone, SCREEN_H, SCREEN_W, restTurn } from "../kit/Phone";
import { Cuts, Take } from "../kit/Take";
import { ThreadLine, awayFrom, humLine, ring } from "../kit/Thread";
import { Enter, Headline } from "../kit/Type";
import { envelopeAngle } from "../kit/voice";
import { color, font } from "../kit/tokens";
import { scenes } from "../timeline";
import { S5_THREAD_Y } from "./Scene5";
import qr from "../data/qr-stall.json";
import envStall from "../data/env-stall-dates.json";

const LEN = scenes.s6.end - scenes.s6.start;
const SW = 9;
const PX = 1440;
const PPP = 1.25;
// The thread's three heights: where scene 5 left it, the height of the card's woven band, the top of the poster.
const Y_A = S5_THREAD_Y;
const Y_B = Math.round(540 + (323 - SCREEN_H / 2) * PPP);
const Y_C = 130;
export const S6_END_THREAD_Y = Y_C;

/** The stall voice starts to record here, and is heard until `S6_VOICE_UNTIL` seconds of its file. */
export const S6_VOICE_AT = 4.0;
export const S6_VOICE_UNTIL = 4.5;
const B_AT = 8.0;
const DETAILS_AT = 9.0;
/** The card arrives here: half a second later than at first, so the WhatsApp field can be read. */
const CARD_AT = 11.0;
/** The cut from the maker to the card is a short dissolve, so no picture of the app is changed. */
const XFADE = 0.16;
// The live take of the card maker (captures/motion/d-live-maker-stall-en-2x):
// the second of the take at which the stall voice starts, and the frames of
// the three stretches that are shown, each at its true speed.
const MAKER_VOICE = 8.635;
const MAKER_RECORD = { first: 414, last: 790 };
const MAKER_CHECK = { first: 1512, last: 1960 };
const MAKER_DETAILS = { first: 2640, last: 3280 };
// The example stall card as the live app shows it (captures/motion/e-card-stall-open-turn-en-2x),
// in two stretches, each at its true speed: a finger rests on the card and the card leans to it,
// then the finger turns the card over to its QR code. The cut between the two joins two frames
// in which the card lies at rest, so nothing jumps. The card is edge on at FLIP_AT.
const FLIP_AT = 12.5;
const TURN_EDGE_ON = 726;
const CARD_LEAN = { dir: "stall-open-turn", first: 435, last: 480, at: CARD_AT };
const CARD_TURN = { dir: "stall-open-turn", first: 681, last: 900, at: FLIP_AT - (TURN_EDGE_ON - 681) / 60 };
const C_AT = 14.0;
const PAPER_AT = 16.0;
/** On the beat at 1:54.0 the drawn code goes up into the thread, as into a printer. */
const INTAKE = 0.5;
/** On the next beat the printed sheet comes out of the thread at its own size, like paper from a printer, with "Print it." (1:54.5). */
const FEED_AT = PAPER_AT + INTAKE;
const FEED = 1.2;
const D_AT = 20.5;
// The visitor's take (captures/motion/e-card-stall-visitor-lines-en-2x): one unbroken stretch at
// its true speed. The card's page is already open when the phone comes in. V_ZERO is the second
// of the scene on which the take's first frame would fall; it is set so that the app marks the
// second line on a beat (2:05.5). Times of the take: the tap on play 5.392, its sound starts
// 6.027, the finger scrolls from 7.721, the captions are in place at 10.337, the app marks
// line 2 at 11.117 and line 3 at 14.300.
const V_ZERO = 27.5 - 11.117;
const V_TAP = V_ZERO + 5.392;
/** The card's own sound starts to play here on the visitor's phone (second 0 of stall-dates.wav). */
export const S6_VISITOR_SOUND_AT = V_ZERO + 6.027;
const V_SCROLL = V_ZERO + 7.721;
const VISITOR = { dir: "stall-visitor-lines", first: 240, last: 1509, at: V_ZERO + 240 / 60 };
const READ_AT = V_TAP + 0.35;

// The phone body in the frame, for the drawing of it.
const BODY = { left: PX - 206 * PPP, top: 540 - 433 * PPP, w: 412 * PPP, h: 866 * PPP, r: 58 * PPP };

/** The thread comes in from the left and goes once around the phone. */
const outlinePath = (y: number) => {
  const { left: l, top: t, w, h, r } = BODY;
  const rr = l + w;
  const b = t + h;
  return (
    `M-8 ${y}L${l} ${y}V${t + r}A${r} ${r} 0 0 1 ${l + r} ${t}H${rr - r}A${r} ${r} 0 0 1 ${rr} ${t + r}` +
    `V${b - r}A${r} ${r} 0 0 1 ${rr - r} ${b}H${l + r}A${r} ${r} 0 0 1 ${l} ${b - r}V${y}`
  );
};

// The maker's first step as plain boxes, in points of the screen: [x, y, w, h, corner].
// They lie where the take shows them when the drawing becomes the screen.
const WIRE_DOWN = 84;
const WIRE: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [19, 28, 246, 44, 22],
  [19, 133, 134, 46, 23],
  [164, 133, 137, 46, 23],
  [19, 257, 352, 44, 8],
  [19, 310, 352, 44, 8],
  [19, 363, 352, 44, 8],
  [150, 452, 90, 36, 6],
  [40, 516, 310, 12, 6],
  [62, 540, 266, 12, 6],
  [19, 608, 352, 47, 24],
  [52, 677, 286, 9, 4],
];

// The woven band of the example stall card, cut out of the capture of the card
// (captures/stills/en/card-stall-front.png): the app's own picture of this
// recording. The thread weaves it left to right, larger than on the card.
const RIBBON_X = 150;
const RIBBON_W = 660;
const RIBBON_H = (RIBBON_W * 226) / 706;

// The printable poster of the example stall card, as the live app prints it on A4.
const POSTER_H = 880;
const POSTER_W = (POSTER_H * 2382) / 3369;
const POSTER_K = POSTER_H / 3369;
const QR_BOX = { x: qr.box[0] * POSTER_K, y: qr.box[1] * POSTER_K, w: (qr.box[2] - qr.box[0]) * POSTER_K };
const MODULE = QR_BOX.w / qr.n;
const POSTER_X_C = PX - (QR_BOX.x + QR_BOX.w / 2);
const POSTER_X_D = 800;

const HONEST = "Example. Not a real business. Computer voice.";

export const Scene6: React.FC = () => {
  const t = useT();
  const tf = t + scenes.s6.start;
  // The pale ground opens out of the thread of scene 5.
  const open = prog(t, -0.4, 0.9, curves.standard);
  const slide = -W * whipK(t, LEN);

  // The thread: level at each of its three heights, travelling between them.
  const y = lerp(lerp(Y_A, Y_B, prog(t, B_AT - 0.3, 0.9, curves.glide)), Y_C, prog(t, C_AT, 0.9, curves.glide));
  const voice = envelopeAngle(envStall, t - S6_VOICE_AT, 0, S6_VOICE_UNTIL) / 45;
  const energy = ring(t, [[B_AT, 5], [CARD_AT, 4], [FEED_AT - 0.05, 6], [D_AT + 0.6, 4]], 1.1, 0.7) + 9 * voice;

  // A: the drawing of the phone, then the phone itself.
  const drawOutline = prog(t, 0.5, 1.3, curves.glide);
  const real = prog(t, 2.3, 0.7, curves.standard);
  // The drawing is flat. Once the real screen has taken its place the phone turns a little.
  const rest1 = restTurn(t, 1);
  const restK = prog(t, 3.0, 1.8, curves.glide);
  const wireOut = 1 - prog(t, 2.5, 0.6, curves.standard);
  // The first phone leaves upwards when the poster is printed.
  const leave = prog(t, C_AT, 0.9, curves.leave);
  const phoneY1 = 540 - leave * 1500;
  const phone1 = t < C_AT + 1.0;

  // The phone nods to each cut of the maker: the words, the details, the card. The turn to the code is the app's own.
  const cuts = [B_AT, DETAILS_AT, CARD_AT];
  const since = cuts.reduce((d, c) => (t >= c ? t - c : d), 9);
  const nod = 1 + 0.028 * (1 - prog(since, 0, 0.5, curves.settle));
  // In on the details while the WhatsApp field is on the screen, and back as the card arrives.
  const [mppp, may] = track(t, [PPP, SCREEN_H / 2], [
    { at: DETAILS_AT + 0.02, dur: 0.5, to: [2.0, 440], ease: curves.fly },
    { at: CARD_AT - 0.4, dur: 0.45, to: [PPP, SCREEN_H / 2], ease: curves.glide },
  ]);

  // B: the weaving, and the band sliding behind the phone into the card.
  const weave = prog(t, B_AT, 1.6, curves.glide);
  const bandGo = prog(t, CARD_AT - 0.5, 1.0, curves.leave);
  const bandX = bandGo * 1180;
  const bandOn = t >= B_AT && bandGo < 1;

  // C: the QR code square by square, the paper out of the thread, the poster.
  const qrDraw = prog(t, C_AT + 0.5, 1.2, curves.linear);
  // The drawn code shrinks to the size it has on the poster and goes up into the thread. Then the
  // sheet comes out of the thread at its own size, like paper from a printer, so nothing grows.
  const intake = prog(t, PAPER_AT, INTAKE, curves.glide);
  const intakeUp = prog(t, PAPER_AT, INTAKE, curves.leave) * (QR_BOX.y + QR_BOX.w + MODULE * 3);
  const paper = prog(t, FEED_AT, FEED, curves.fly);
  // Once the sheet is out it keeps coming a little closer, so the held poster is never dead still.
  const zoom = lerp(1.9, 1, intake) * pushAt(t, FEED_AT + FEED, READ_AT + 0.7, 1, 1.035);
  const toD = prog(t, D_AT, 1.1, curves.glide);
  const posterX = lerp(POSTER_X_C, POSTER_X_D, toD);
  const posterOut = prog(t, READ_AT - 0.2, 0.9, curves.leave);
  const posterOn = t >= C_AT + 0.4 && posterOut < 1;
  const qrCx = QR_BOX.x + QR_BOX.w / 2;
  const qrCy = QR_BOX.y + QR_BOX.w / 2;
  const scan = prog(t, D_AT + 0.35, 0.35, curves.standard) * (1 - prog(t, D_AT + 1.05, 0.3, curves.standard));

  // D: the visitor's phone.
  const visitorIn = prog(t, D_AT, 1.1, curves.settle);
  // It comes in beside the poster, steps to the middle once play is tapped, and goes in on the
  // captions while the finger scrolls down to them.
  const [vx, vy, vppp, vay] = track(t, [1640, 560, 1.25, 422], [
    { at: READ_AT, dur: 1.2, to: [PX, 540, 1.6, 345] },
    { at: V_SCROLL, dur: 2.6, to: [PX, 540, 1.75, 468] },
    { at: V_SCROLL + 2.6, dur: LEN - V_SCROLL - 2.6 + 0.4, to: [PX, 540, 1.79, 469], ease: curves.linear },
  ] as Move[]);

  const left1 = BODY.left;
  const amp = (x: number) => {
    if (t < C_AT) return energy * awayFrom(x, left1 - 30, left1 + BODY.w + 30, 220);
    const pl = posterX - 20;
    return energy * awayFrom(x, pl, pl + POSTER_W + 40, 200) * (t >= D_AT ? awayFrom(x, vx - 206 * vppp - 30, vx + 206 * vppp + 30, 200) : 1);
  };

  return (
    <AbsoluteFill
      style={{
        clipPath: open < 1 ? `inset(${Math.max(0, Y_A - 6) * (1 - open)}px 0 ${(H - Y_A - 6) * (1 - open)}px 0)` : undefined,
        transform: slide ? `translateX(${slide}px)` : undefined,
      }}
    >
      <SkyGround poolX={PX} poolY={520} level={voice * 0.6} />
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        <ThreadLine d={humLine(-8, t < 2.3 ? left1 : W * 2, () => y, tf, amp)} sw={SW} color={color.black} />
        {/* The thread goes once around the phone it is about to become. */}
        {t < 3.2 && <ThreadLine d={outlinePath(Y_A)} sw={SW} color={color.black} drawn={drawOutline} opacity={wireOut} />}
      </svg>

      {/* The voice, woven: the band of the card, laid along the thread. */}
      {bandOn && (
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: RIBBON_W,
            height: RIBBON_H,
            transform: `translate(${RIBBON_X + bandX}px, ${y - RIBBON_H / 2}px)`,
            clipPath: `inset(0 ${(1 - weave) * 100}% 0 0 round 8px)`,
          }}
        >
          <Img src={staticFile("captures/crops/stall-band.png")} style={{ width: RIBBON_W, height: RIBBON_H, display: "block" }} />
        </div>
      )}

      {/* The drawing of the maker's first step, in the place where the screen will be. */}
      {t < 3.2 && (
        <svg
          viewBox={`0 0 ${SCREEN_W} ${SCREEN_H}`}
          width={SCREEN_W * PPP}
          height={SCREEN_H * PPP}
          style={{ position: "absolute", left: PX - (SCREEN_W / 2) * PPP, top: 540 - (SCREEN_H / 2) * PPP, opacity: wireOut }}
        >
          {WIRE.map(([x, yy, w, h, r], i) => (
            <rect
              key={i}
              x={x}
              y={yy + WIRE_DOWN}
              width={w}
              height={h}
              rx={r}
              fill={`rgba(0,0,12,${0.06 * prog(t, 1.5 + i * 0.07, 0.5, curves.standard)})`}
              stroke="rgba(0,0,12,0.78)"
              strokeWidth={2}
              pathLength={1}
              strokeDasharray="1 1"
              strokeDashoffset={1 - prog(t, 1.1 + i * 0.07, 0.7, curves.glide)}
            />
          ))}
        </svg>
      )}

      {phone1 && real > 0 && (
        <Phone x={PX} y={phoneY1} ay={may} ppp={mppp * nod} on="light" opacity={real} shadow={real} turnY={rest1.turnY * restK} turnX={rest1.turnX * restK}>
          {t < B_AT ? (
            <Take dir="maker" {...MAKER_RECORD} at={MAKER_RECORD.first / 60 + S6_VOICE_AT - MAKER_VOICE} />
          ) : t < DETAILS_AT ? (
            <Take dir="maker" {...MAKER_CHECK} at={B_AT} />
          ) : t < CARD_AT + XFADE ? (
            <div style={{ position: "relative", width: SCREEN_W, height: SCREEN_H }}>
              <Take dir="maker" {...MAKER_DETAILS} at={DETAILS_AT} />
              {t >= CARD_AT && (
                <div style={{ position: "absolute", left: 0, top: 0, opacity: prog(t, CARD_AT, XFADE, curves.linear) }}>
                  <Cuts list={[CARD_LEAN, CARD_TURN]} />
                </div>
              )}
            </div>
          ) : (
            <Cuts list={[CARD_LEAN, CARD_TURN]} />
          )}
        </Phone>
      )}

      {/* The poster: its QR code first, square by square, then the sheet out of the thread. */}
      {posterOn && (
        <AbsoluteFill style={{ clipPath: `inset(${Y_C}px 0 0 0)` }}>
        <div
          style={{
            position: "absolute",
            left: 0,
            top: Y_C,
            width: POSTER_W,
            height: POSTER_H,
            transformOrigin: `${qrCx}px ${qrCy}px`,
            // Moved by a transform, so it glides between pixels.
            transform: `translateX(${posterX - posterOut * 1500}px) scale(${zoom})`,
          }}
        >
          <div style={{ position: "absolute", inset: 0 }}>
            <div
              style={{
                position: "absolute",
                inset: 0,
                transform: `translateY(${-(1 - paper) * (POSTER_H + 20)}px)`,
                boxShadow: "0 30px 60px rgba(0,26,92,0.22), 0 4px 10px rgba(0,26,92,0.12)",
                background: "#fff",
              }}
            >
              <Img src={staticFile("captures/print/stall-poster.png")} style={{ width: POSTER_W, height: POSTER_H, display: "block" }} />
            </div>
          </div>
          {t < FEED_AT && (
            <div
              style={{
                position: "absolute",
                left: QR_BOX.x - MODULE * 2,
                top: QR_BOX.y - MODULE * 2,
                width: QR_BOX.w + MODULE * 4,
                height: QR_BOX.w + MODULE * 4,
                background: "#fff",
                opacity: prog(t, C_AT + 0.3, 0.4, curves.standard),
                transform: intakeUp > 0 ? `translateY(${-intakeUp}px)` : undefined,
              }}
            />
          )}
          {t < FEED_AT && (
            <svg
              viewBox={`0 0 ${qr.n} ${qr.n}`}
              width={QR_BOX.w}
              height={QR_BOX.w}
              style={{ position: "absolute", left: QR_BOX.x, top: QR_BOX.y, transform: intakeUp > 0 ? `translateY(${-intakeUp}px)` : undefined }}
              shapeRendering="crispEdges"
            >
              {qr.modules.map((row, r) =>
                row.map((m, c) => (m && (r * qr.n + c) / (qr.n * qr.n) < qrDraw ? <rect key={`${r}-${c}`} x={c} y={r} width={1.02} height={1.02} fill="#000145" /> : null)),
              )}
            </svg>
          )}
          {/* The scan: four corners around the code, nothing more. */}
          {scan > 0 && (
            <svg
              viewBox="0 0 100 100"
              width={QR_BOX.w + 44}
              height={QR_BOX.w + 44}
              style={{ position: "absolute", left: QR_BOX.x - 22, top: QR_BOX.y - 22, opacity: scan, transform: `scale(${lerp(1.12, 1, scan)})` }}
            >
              <path d="M2 22V2H22M78 2H98V22M98 78V98H78M22 98H2V78" fill="none" stroke={color.blue} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </div>
        </AbsoluteFill>
      )}

      {t >= D_AT && (
        <Phone x={vx + (1 - visitorIn) * 760} y={vy + (1 - visitorIn) * 380} ay={vay} ppp={vppp} lean={(1 - visitorIn) * 7} on="light" {...restTurn(t, 1, 3)}>
          <Take {...VISITOR} />
        </Phone>
      )}

      <div style={{ position: "absolute", left: 120, top: 330 }}>
        <Headline at={0.5} out={B_AT - 0.5} size={88} color={color.black} accent={color.blue} lines={[["A", "family", "business", "has"], [{ w: "one", accent: true }, { w: "minute", accent: true }, "to", "talk."]]} />
      </div>
      <div style={{ position: "absolute", left: 120, top: 560 }}>
        <Headline at={B_AT + 0.5} out={C_AT - 0.3} size={92} color={color.black} accent={color.blue} lines={[["Rawi", "turns", "it"], ["into", "a", { w: "card.", accent: true }]]} />
      </div>
      <div style={{ position: "absolute", left: 120, top: 400 }}>
        <Headline at={FEED_AT} out={D_AT + 0.3} size={96} color={color.black} accent={color.blue} lines={[[{ w: "Print", accent: true }, { w: "it.", accent: true }], ["Put", "it", "on", "the", "stall."]]} />
      </div>
      <div style={{ position: "absolute", left: 120, top: 400 }}>
        <Headline at={22.5} out={LEN - 0.6} size={92} color={color.black} accent={color.blue} lines={[["Now", "every", "visitor"], [{ w: "understands.", accent: true }]]} />
      </div>

      {/* What is real here: on screen for as long as the example stall is */}
      <Enter at={2.6} out={LEN - 0.5} dist={14} blur={4} style={{ position: "absolute", left: 120, bottom: 76 }}>
        <div style={{ fontFamily: font.latin, fontSize: 30, fontWeight: 500, lineHeight: 1.36, color: "rgba(0,0,12,0.82)", whiteSpace: "nowrap" }}>
          <div>{HONEST}</div>
          <div style={{ opacity: prog(t, READ_AT, 0.5, curves.standard) }}>Its lines are the script. Its English was written by hand.</div>
        </div>
      </Enter>
    </AbsoluteFill>
  );
};
