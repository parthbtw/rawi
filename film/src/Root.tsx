import React from "react";
import { Composition, Still } from "remotion";
import { FPS, H, W } from "./kit/core";
import { FrameListen, FrameOpening, FrameProof } from "./frames/StyleFrames";

export const Root: React.FC = () => (
  <>
    <Still id="FrameOpening" component={FrameOpening} width={W} height={H} />
    <Still id="FrameListen" component={FrameListen} width={W} height={H} />
    <Still id="FrameProof" component={FrameProof} width={W} height={H} />
    <Composition id="FrameOpeningClip" component={FrameOpening} width={W} height={H} fps={FPS} durationInFrames={60} />
  </>
);
