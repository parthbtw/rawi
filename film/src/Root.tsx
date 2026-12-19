import React from "react";
import { Composition, Still } from "remotion";
import { Film, FilmSub } from "./Film";
import { FrameListen, FrameOpening, FrameProof } from "./frames/StyleFrames";
import { Thumb } from "./frames/Thumb";
import { FPS, H, TOTAL_FRAMES, W } from "./kit/core";
import { Probe } from "./probe/Probe";

const Sub2: React.FC = () => <FilmSub sub={2} />;
const Sub4: React.FC = () => <FilmSub sub={4} />;
const Sub6: React.FC = () => <FilmSub sub={6} />;
const Sub8: React.FC = () => <FilmSub sub={8} />;

export const Root: React.FC = () => (
  <>
    <Composition id="Film" component={Film} width={W} height={H} fps={FPS} durationInFrames={TOTAL_FRAMES} />
    <Composition id="FilmSub2" component={Sub2} width={W} height={H} fps={FPS * 2} durationInFrames={TOTAL_FRAMES * 2} />
    <Composition id="FilmSub4" component={Sub4} width={W} height={H} fps={FPS * 4} durationInFrames={TOTAL_FRAMES * 4} />
    <Composition id="FilmSub6" component={Sub6} width={W} height={H} fps={FPS * 6} durationInFrames={TOTAL_FRAMES * 6} />
    <Composition id="FilmSub8" component={Sub8} width={W} height={H} fps={FPS * 8} durationInFrames={TOTAL_FRAMES * 8} />
    <Composition id="Probe" component={Probe} width={W} height={H} fps={FPS} durationInFrames={120} />
    <Still id="FrameOpening" component={FrameOpening} width={W} height={H} />
    <Still id="FrameListen" component={FrameListen} width={W} height={H} />
    <Still id="FrameProof" component={FrameProof} width={W} height={H} />
    <Still id="Thumb" component={Thumb} width={W} height={H} />
  </>
);
