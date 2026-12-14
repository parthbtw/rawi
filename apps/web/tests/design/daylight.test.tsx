import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Backdrop } from "@/components/ui";
import { AL_DHAFRA, daylightAt, daylightFor, sunElevation } from "@/design/daylight";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** A moment in Al Dhafra time (UTC+4) on 14 December 2026. */
const dhafra = (time: string) => new Date(`2026-12-14T${time}+04:00`);

describe("the sun over Al Dhafra", () => {
  // Published times for Zayed City on 14 December 2026: civil twilight from
  // 06:34:14, sunrise 06:58:56, solar noon 12:19:46 at 43.13 degrees, sunset
  // 17:40:33, civil twilight until 18:05:14. Sunrise and sunset put the sun's
  // centre 0.833 degrees below the horizon, civil twilight 6 degrees below.
  it.each([
    ["06:34:14", -6],
    ["06:58:56", -0.833],
    ["12:19:46", 43.13],
    ["17:40:33", -0.833],
    ["18:05:14", -6],
  ])("puts the sun where the almanac does at %s", (time, published) => {
    expect(Math.abs(sunElevation(dhafra(time)) - published)).toBeLessThan(0.15);
  });

  it("stands almost overhead at noon on the longest day, near the Tropic of Cancer", () => {
    let highest = -90;
    for (let minute = 0; minute < 24 * 60; minute += 1) {
      const at = new Date(Date.UTC(2026, 5, 21, 0, minute));
      highest = Math.max(highest, sunElevation(at, AL_DHAFRA.latitude, AL_DHAFRA.longitude));
    }
    expect(highest).toBeGreaterThan(89.5);
    expect(highest).toBeLessThanOrEqual(90);
  });
});

describe("how much dusk and night a gradient shows", () => {
  it("shows full colour by day", () => {
    expect(daylightFor(43)).toEqual({ dusk: 0, night: 0 });
    expect(daylightFor(10)).toEqual({ dusk: 0, night: 0 });
  });

  it("is warmest with the sun just above the horizon", () => {
    expect(daylightFor(1)).toEqual({ dusk: 1, night: 0 });
    const sunset = daylightFor(-0.833);
    expect(sunset.dusk).toBeGreaterThan(0.9);
    expect(sunset.night).toBeLessThan(0.05);
  });

  it("gives way to night through twilight", () => {
    expect(daylightFor(-6)).toEqual({ dusk: 0.301, night: 0.5 });
    expect(daylightFor(-12)).toEqual({ dusk: 0, night: 1 });
    expect(daylightFor(-40)).toEqual({ dusk: 0, night: 1 });
  });

  it("never jumps: night only grows as the sun sinks, and the warm light only grows on the way to the horizon", () => {
    let last = daylightFor(30);
    for (let elevation = 29.5; elevation >= -30; elevation -= 0.5) {
      const now = daylightFor(elevation);
      expect(now.night).toBeGreaterThanOrEqual(last.night);
      if (elevation >= 1) expect(now.dusk).toBeGreaterThanOrEqual(last.dusk);
      else expect(now.dusk).toBeLessThanOrEqual(last.dusk);
      expect(Math.abs(now.dusk - last.dusk)).toBeLessThan(0.15);
      expect(Math.abs(now.night - last.night)).toBeLessThan(0.15);
      last = now;
    }
  });

  it("reads the clock in Al Dhafra, whatever the phone's time zone", () => {
    expect(daylightAt(dhafra("09:00:00"))).toEqual({ dusk: 0, night: 0 });
    expect(daylightAt(dhafra("17:40:00")).dusk).toBeGreaterThan(0.9);
    expect(daylightAt(dhafra("19:30:00"))).toEqual({ dusk: 0, night: 1 });
  });
});

describe("Backdrop daylight", () => {
  const rootOf = (container: HTMLElement) => container.firstElementChild as HTMLElement;

  it("draws no daylight layers unless asked", () => {
    const { container } = render(<Backdrop gradient="welcome" grid="dark" />);
    const root = rootOf(container);
    expect(root.style.getPropertyValue("--dusk")).toBe("");
    expect(root.querySelector('[class*="dusk"]')).toBeNull();
    expect(root.querySelector('[class*="night"]')).toBeNull();
  });

  it("shows a fixed moment", () => {
    const { container } = render(<Backdrop gradient="welcome" daylight={dhafra("19:30:00")} />);
    const root = rootOf(container);
    expect(root.style.getPropertyValue("--dusk")).toBe("0");
    expect(root.style.getPropertyValue("--night")).toBe("1");
    expect(root.querySelector('[class*="dusk"]')).not.toBeNull();
    expect(root.querySelector('[class*="night"]')).not.toBeNull();
  });

  it("follows the clock every minute and when the page comes back into view", () => {
    vi.useFakeTimers({ now: dhafra("17:40:00"), toFake: ["Date", "setInterval", "clearInterval"] });
    const { container, unmount } = render(<Backdrop gradient="homeTop" daylight />);
    const root = rootOf(container);
    expect(Number(root.style.getPropertyValue("--dusk"))).toBeGreaterThan(0.9);

    vi.setSystemTime(dhafra("19:30:00"));
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(root.style.getPropertyValue("--night")).toBe("1");

    vi.setSystemTime(dhafra("09:00:00"));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(root.style.getPropertyValue("--night")).toBe("0");
    expect(root.style.getPropertyValue("--dusk")).toBe("0");

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
