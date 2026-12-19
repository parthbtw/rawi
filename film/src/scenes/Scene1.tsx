// Scene 1, 0:00 to 0:08. Silence, a flat thread, then a voice opens the
// diamond. Pure black. The voice is real Emirati speech from the Mixat
// dataset; the diamond follows its real loudness by the rule of the app's
// voice meter.
import React from "react";
import { AbsoluteFill } from "remotion";
import { H, W, curves, lerp, prog, useT } from "../kit/core";
import { BlackGround } from "../kit/Ground";
import { Stitch, ThreadLine, awayFrom, humPath } from "../kit/Thread";
import { Headline, Label } from "../kit/Type";
import { color } from "../kit/tokens";
import { envelopeAngle } from "../kit/voice";
import env994 from "../data/env-mixat-test-00994.json";

/** Second of the film at which the first voice starts. */
export const S1_VOICE_AT = 2.0;
/** How much of clip 00994 is heard here: its first phrase. */
export const S1_VOICE_UNTIL = 4.55;

/** The size of the thread's quiet hum once the music has begun, in px. */
export const S1_HUM = 1.3;

export const S1_END_Y = 400;
export const S1_END_SW = 36;

export const Scene1: React.FC = () => {
  const t = useT();
  // After a moment of black the thread is drawn across in one stroke, seen from very close,
  // then lies flat in the silence until the voice.
  const drawn = prog(t, 0.35, 0.9, curves.glide);
  // A voice: the camera eases back until the whole stitch is in view.
  const back = prog(t, 2.0, 2.6, curves.glide);
  const sw = lerp(54, S1_END_SW, back);
  const y = lerp(H / 2, S1_END_Y, prog(t, 2.3, 2.2, curves.glide));
  const angle = envelopeAngle(env994, t - S1_VOICE_AT, 0, S1_VOICE_UNTIL);
  // In silence the thread is flat. With the voice it starts to hum, swelling most on the loudest
  // syllables so that a viewer without sound sees the voice too, and it keeps humming quietly once
  // the music has begun. The diamond itself keeps the app's voice meter rule.
  const swell = Math.pow(Math.min(1, Math.max(0, (angle - 26) / 7)), 2);
  const energy = 7 * (angle / 45) * (1 + 1.6 * swell) + S1_HUM * prog(t, 4.0, 2.5, curves.linear);
  const markL = W / 2 - 9 * sw;
  const markR = W / 2 + 9 * sw;
  const amp = (x: number) => energy * awayFrom(x, markL, markR, 220);

  return (
    <AbsoluteFill>
      <BlackGround />
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
        {drawn < 1 ? (
          <ThreadLine d={`M0 ${y}H${W}`} sw={sw} color={color.white} drawn={drawn} />
        ) : (
          <>
            <Stitch cx={W / 2} cy={y} sw={sw} angle={angle} color={color.white} />
            <ThreadLine d={humPath(-4, markL + 1, y, t, amp)} sw={sw} color={color.white} />
            <ThreadLine d={humPath(markR - 1, W + 4, y, t, amp)} sw={sw} color={color.white} />
          </>
        )}
      </svg>
      <div style={{ position: "absolute", left: 0, right: 0, top: 664 }}>
        <Headline at={3.5} out={7.35} align="center" size={124} lines={[["Every", "place", "has", "a", { w: "voice.", accent: true }]]} />
      </div>
      <Label at={S1_VOICE_AT} style={{ position: "absolute", left: 96, bottom: 112 }}>
        Real Emirati speech, from the Mixat dataset
      </Label>
    </AbsoluteFill>
  );
};
