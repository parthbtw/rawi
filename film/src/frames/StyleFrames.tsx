// Three style frames: the opening, Listen and the proof. They fix the look
// before the scenes are built: grounds, thread, phone frame, type and labels.
import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { H, W } from "../kit/core";
import { BlackGround, SkyGround } from "../kit/Ground";
import { PHONE_ASPECT, Phone, SCREEN_H, SCREEN_W } from "../kit/Phone";
import { Stitch, ThreadLine } from "../kit/Thread";
import { Headline, Label } from "../kit/Type";
import { color, font } from "../kit/tokens";
import "../kit/fonts";

const Svg: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
    {children}
  </svg>
);

/** Scene 1, about 0:05. Black, the thread, a voice has opened the diamond. */
export const FrameOpening: React.FC = () => {
  const y = 420;
  const sw = 16;
  return (
    <AbsoluteFill>
      <BlackGround />
      <Svg>
        <Stitch cx={W / 2} cy={y} sw={sw} angle={45} armL={W / 2} armR={W / 2} color={color.white} />
      </Svg>
      <div style={{ position: "absolute", left: 0, right: 0, top: 622 }}>
        <Headline
          at={-5}
          align="center"
          size={122}
          lines={[["Every", "place", "has", "a", { w: "voice.", accent: true }]]}
        />
      </div>
      <Label at={-5} style={{ position: "absolute", left: 96, bottom: 76 }} color="rgba(255,255,255,0.72)">
        Real Emirati speech, from the Mixat dataset
      </Label>
    </AbsoluteFill>
  );
};

/** Scene 4, about 0:38. Calm pale ground, the phone, the thread running into the app's own mark. */
export const FrameListen: React.FC = () => {
  const phoneH = 936;
  const px = 1372;
  const py = 546;
  const s = phoneH / (SCREEN_H + 22);
  const phoneLeft = px - (phoneH * PHONE_ASPECT) / 2;
  const screenTop = py - phoneH / 2 + 11 * s;
  // The app's own mark on this screen sits 110.6 points under the top of the screen.
  const markY = screenTop + 110.6 * s;
  const sw = 3.4 * (s / 1.0);
  return (
    <AbsoluteFill>
      <SkyGround />
      <Svg>
        <ThreadLine d={`M0 ${markY}H${phoneLeft + 2}`} sw={sw} color={color.black} />
      </Svg>
      <Phone x={px} y={py} height={phoneH} on="light">
        <Img
          src={staticFile("captures/stills/story-00565-en.png")}
          style={{ width: SCREEN_W, height: SCREEN_H, display: "block" }}
        />
      </Phone>
      <div style={{ position: "absolute", left: 128, top: 372 }}>
        <Headline
          at={-5}
          size={128}
          color={color.black}
          accent={color.blue}
          lines={[["Someone", "speaks"], [{ w: "Emirati.", accent: true }]]}
        />
      </div>
      <Label at={-5} style={{ position: "absolute", left: 132, top: 676 }} color="rgba(0,0,0,0.62)" size={28}>
        Live app, one take, not sped up
      </Label>
      <div
        style={{
          position: "absolute",
          left: 132,
          bottom: 44,
          fontFamily: font.latin,
          fontSize: 20,
          color: "rgba(0,0,0,0.45)",
        }}
      >
        Style frame note: the phone shows the app's saved story of the same clip. The film uses the live Listen take here.
      </div>
    </AbsoluteFill>
  );
};

type Row = { name: string; value: number; rawi?: boolean };
type Group = { title: string; rows: Row[] };

// Word error rate with "and" joined, from docs/benchmark.md.
const groups: Group[] = [
  {
    title: "Mixat test set",
    rows: [
      { name: "Rawi", value: 11.9, rawi: true },
      { name: "The same model, before our training", value: 16.0 },
      { name: "OpenAI gpt-transcribe", value: 17.7 },
    ],
  },
  {
    title: "Casablanca Emirati test set",
    rows: [
      { name: "Rawi", value: 22.6, rawi: true },
      { name: "The same model, before our training", value: 30.7 },
      { name: "OpenAI gpt-transcribe", value: 36.8 },
    ],
  },
];

/** Scene 9, about 3:12. Calm pale ground, the thread is the bars of the chart, one scale for both tests. */
export const FrameProof: React.FC = () => {
  const xName = 128;
  const x0 = 720;
  const perPoint = 24;
  const sw = 8;
  const pitch = 84;
  const groupTop = [352, 690];
  return (
    <AbsoluteFill>
      <SkyGround />
      <div style={{ position: "absolute", left: xName, top: 70 }}>
        <Headline
          at={-5}
          size={70}
          color={color.black}
          lines={[["Words", "wrong,", "on", "real", "Emirati", "speech."]]}
        />
        <Headline at={-5} size={70} color={color.blue} lines={[["Lower", "is", "better."]]} style={{ marginTop: 4 }} />
      </div>
      <Svg>
        {groups.map((g, gi) =>
          g.rows.map((row, i) => {
            const y = groupTop[gi] + i * pitch;
            const x1 = x0 + row.value * perPoint;
            return row.rawi ? (
              <Stitch
                key={g.title + row.name}
                cx={x1 - 9 * sw}
                cy={y}
                sw={sw}
                angle={45}
                armL={x1 - 13 * sw - x0}
                armR={5 * sw}
                color={color.blue}
              />
            ) : (
              <ThreadLine key={g.title + row.name} d={`M${x0} ${y}H${x1}`} sw={sw} color={color.black} />
            );
          }),
        )}
      </Svg>
      {groups.map((g, gi) => (
        <React.Fragment key={g.title}>
          <div
            style={{
              position: "absolute",
              left: xName,
              top: groupTop[gi] - 92,
              fontFamily: font.latin,
              fontSize: 26,
              fontWeight: 500,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "rgba(0,0,0,0.55)",
            }}
          >
            {g.title}
          </div>
          {g.rows.map((row, i) => {
            const y = groupTop[gi] + i * pitch;
            const x1 = x0 + row.value * perPoint;
            return (
              <React.Fragment key={row.name}>
                <div
                  style={{
                    position: "absolute",
                    left: xName,
                    top: y - 21,
                    fontFamily: font.latin,
                    fontSize: 32,
                    lineHeight: "42px",
                    fontWeight: row.rawi ? 600 : 400,
                    color: row.rawi ? color.blue : "rgba(0,0,0,0.78)",
                  }}
                >
                  {row.name}
                </div>
                <div
                  style={{
                    position: "absolute",
                    left: x1 + 28,
                    top: y - 36,
                    fontFamily: font.latin,
                    fontSize: 62,
                    lineHeight: "72px",
                    fontWeight: 500,
                    letterSpacing: "-0.02em",
                    fontVariantNumeric: "tabular-nums",
                    color: row.rawi ? color.blue : color.black,
                  }}
                >
                  {row.value.toFixed(1)}
                  <span style={{ fontSize: 36, letterSpacing: 0, marginLeft: 4 }}>%</span>
                </div>
              </React.Fragment>
            );
          })}
        </React.Fragment>
      ))}
      <Label at={-5} style={{ position: "absolute", left: xName, bottom: 62 }} color="rgba(0,0,0,0.62)" size={26}>
        Never trained on these tests. Trained on other clips from the same two collections.
      </Label>
    </AbsoluteFill>
  );
};
