import { springTiming, TransitionSeries } from "@remotion/transitions";
import { slide } from "@remotion/transitions/slide";
import { Audio } from "@remotion/media";
import { AbsoluteFill, interpolate, staticFile } from "remotion";
import { SnapCnUIProvider } from "../lib/snap-cn-ui";
import { fontFamily } from "../theme";
import { InstallWalkthrough } from "./install";
import { ClickScene, DockedScene, HookScene, MeetScene, MinimizeScene, OutroScene, ScaleScene, StarScene } from "./scenes";
import { BRAND, L } from "./ui";

// Slides, not fades: the scenes are transparent over one canvas, so a fade would
// draw both shots on top of each other for the whole overlap.
const beat = { presentation: slide(), timing: springTiming({ durationInFrames: 18, config: { damping: 200 } }) };

// 9 beats, 8 slides of 18f: 1785 - 144 = 1641 frames (about 55s).
export const LaunchLight: React.FC = () => (
  <SnapCnUIProvider
    mode="light"
    theme={{ background: BRAND.canvasTop, foreground: BRAND.ink, primary: BRAND.accent, mutedForeground: L.text2, border: L.border, fontFamily }}
  >
    <AbsoluteFill style={{ background: `linear-gradient(180deg, ${BRAND.canvasTop} 0%, ${BRAND.canvasBottom} 100%)` }}>
      {/* Background music. The track drops to a quieter breakdown at 0:45, which lands
          on the install walkthrough. It is mastered loud, so it sits under the click
          sounds; short fade in, 2s fade out. (scripts/make-music.mjs makes an alternative bed.) */}
      <Audio
        name="Music"
        src={staticFile("music/soundsurfer-product-video-590799.mp3")}
        volume={(f) => interpolate(f, [0, 12, 1581, 1641], [0, 0.4, 0.4, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })}
      />
      <TransitionSeries>
        <TransitionSeries.Sequence name="Hook" durationInFrames={90}>
          <HookScene />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...beat} />
        <TransitionSeries.Sequence name="Dockside" durationInFrames={90}>
          <MeetScene />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...beat} />
        <TransitionSeries.Sequence name="Inside TradingView" durationInFrames={200}>
          <DockedScene />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...beat} />
        <TransitionSeries.Sequence name="One click" durationInFrames={150}>
          <ClickScene />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...beat} />
        <TransitionSeries.Sequence name="Minimize" durationInFrames={180}>
          <MinimizeScene />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...beat} />
        <TransitionSeries.Sequence name="1,000 symbols" durationInFrames={75}>
          <ScaleScene />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...beat} />
        <TransitionSeries.Sequence name="Install, step by step" durationInFrames={730}>
          <InstallWalkthrough />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...beat} />
        <TransitionSeries.Sequence name="Star the repo" durationInFrames={150}>
          <StarScene />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition {...beat} />
        <TransitionSeries.Sequence name="Outro" durationInFrames={120}>
          <OutroScene />
        </TransitionSeries.Sequence>
      </TransitionSeries>
    </AbsoluteFill>
  </SnapCnUIProvider>
);

// The walkthrough on its own (for the README or release notes): same canvas, theme and music.
export const InstallGuide: React.FC = () => (
  <SnapCnUIProvider
    mode="light"
    theme={{ background: BRAND.canvasTop, foreground: BRAND.ink, primary: BRAND.accent, mutedForeground: L.text2, border: L.border, fontFamily }}
  >
    <AbsoluteFill style={{ background: `linear-gradient(180deg, ${BRAND.canvasTop} 0%, ${BRAND.canvasBottom} 100%)` }}>
      <Audio
        name="Music"
        src={staticFile("music/soundsurfer-product-video-590799.mp3")}
        volume={(f) => interpolate(f, [0, 12, 670, 730], [0, 0.3, 0.3, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })}
      />
      <InstallWalkthrough />
    </AbsoluteFill>
  </SnapCnUIProvider>
);
