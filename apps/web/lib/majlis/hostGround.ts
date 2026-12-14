// The host header's gradient follows the host's voice, but its glow stops
// at 0.8 of the mark's scale. At full glow, white text on a phone's header
// fell under 4.5 to 1 (the title to 4.3, the Arabic live tag to 3.7); up to
// 0.8 every header text stays at 4.9 or more. The meter keeps the real
// loudness and still opens fully. An easy choice to change: only phones
// needed it, and 1440 wide passed at full glow.
export const GROUND_CAP_LEVEL = 0.8;

// The loudness that puts the mark's scale (-55 to -12 dBFS) at the cap.
export const GROUND_CAP_RMS = 10 ** ((-55 + GROUND_CAP_LEVEL * 43) / 20);

// What the header's gradient is fed for a loudness.
export function groundLoudness(rms: number): number {
  return Math.min(rms, GROUND_CAP_RMS);
}
