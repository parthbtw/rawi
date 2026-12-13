// Public settings the server passes to the screens. Both are set in Vercel
// for every target; see docs/research.md and apps/web/README.md.
//
//   NEXT_PUBLIC_ASR_URL           the speech service, woken only by an upload
//   NEXT_PUBLIC_SAMPLES_BASE_URL  the public folder with the stories' audio

export function publicSetting(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function asrUrl(): string | null {
  return publicSetting(process.env.NEXT_PUBLIC_ASR_URL);
}

export function samplesBaseUrl(): string | null {
  return publicSetting(process.env.NEXT_PUBLIC_SAMPLES_BASE_URL);
}
