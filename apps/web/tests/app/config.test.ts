import { afterEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/(app)/home/page";
import { HomeScreen } from "@/components/app/HomeScreen";
import { asrUrl, savedCaptionsOnly } from "@/lib/app/config";

// Which captions a recorder gets on each kind of build. Preview builds are
// not on the speech service's list of allowed addresses, so they must never
// ask it (or wake it); the live site must never show placeholder captions.

const SERVICE = "https://speech.example";
const SAMPLES = "https://samples.example/samples";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("saved captions", () => {
  it("are used on preview builds, even though they know the service's address", () => {
    vi.stubEnv("NEXT_PUBLIC_ASR_URL", SERVICE);
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", "preview");
    expect(asrUrl()).toBe(SERVICE);
    expect(savedCaptionsOnly()).toBe(true);
  });

  it("are not used on the live site, nor on a local build with the service", () => {
    vi.stubEnv("NEXT_PUBLIC_ASR_URL", SERVICE);
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", "production");
    expect(savedCaptionsOnly()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", undefined);
    expect(savedCaptionsOnly()).toBe(false);
  });

  it("are used wherever the service has no address", () => {
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_ASR_URL", "  ");
    expect(asrUrl()).toBeNull();
    expect(savedCaptionsOnly()).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_ASR_URL", undefined);
    expect(savedCaptionsOnly()).toBe(true);
  });
});

describe("the Home page", () => {
  it("gives Home the service's address, whether to use saved captions and the stories' audio folder", () => {
    vi.stubEnv("NEXT_PUBLIC_ASR_URL", SERVICE);
    vi.stubEnv("NEXT_PUBLIC_SAMPLES_BASE_URL", SAMPLES);
    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", "production");
    const live = HomePage();
    expect(live.type).toBe(HomeScreen);
    expect(live.props).toEqual({ asrUrl: SERVICE, savedCaptions: false, samplesBaseUrl: SAMPLES });

    vi.stubEnv("NEXT_PUBLIC_VERCEL_ENV", "preview");
    expect(HomePage().props).toEqual({ asrUrl: SERVICE, savedCaptions: true, samplesBaseUrl: SAMPLES });

    // Without the folder, the phrase of the day offers no sound.
    vi.stubEnv("NEXT_PUBLIC_SAMPLES_BASE_URL", undefined);
    expect(HomePage().props.samplesBaseUrl).toBeNull();
  });
});
