// The sun over Al Dhafra, for gradients that follow the real time of day.
// Pure functions, so tests and the gallery can ask about any moment.

/** Zayed City (Madinat Zayed), the main town of Al Dhafra. */
export const AL_DHAFRA = { latitude: 23.654, longitude: 53.705 } as const;

const RAD = Math.PI / 180;

/**
 * The sun's height above the horizon in degrees at a moment and place,
 * without refraction. Uses the low precision formulas of the Astronomical
 * Almanac, good to about a hundredth of a degree for years near 2000; far
 * more than a colour needs. Negative below the horizon.
 */
export function sunElevation(at: Date, latitude: number = AL_DHAFRA.latitude, longitude: number = AL_DHAFRA.longitude): number {
  // Days since noon on 1 January 2000 (J2000.0).
  const n = at.getTime() / 86_400_000 - 10_957.5;
  const meanLongitude = 280.46 + 0.9856474 * n;
  const meanAnomaly = (357.528 + 0.9856003 * n) * RAD;
  const eclipticLongitude = (meanLongitude + 1.915 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly)) * RAD;
  const obliquity = (23.439 - 0.0000004 * n) * RAD;
  const rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(eclipticLongitude), Math.cos(eclipticLongitude));
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLongitude));
  // Greenwich mean sidereal time in degrees, then the local hour angle.
  const siderealDegrees = 280.46061837 + 360.98564736629 * n;
  const hourAngle = (siderealDegrees + longitude) * RAD - rightAscension;
  const lat = latitude * RAD;
  const sine = Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(hourAngle);
  return Math.asin(Math.max(-1, Math.min(1, sine))) / RAD;
}

function smooth(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export type Daylight = {
  /** The warm light of sunrise and sunset, 0 to 1: strongest with the sun on the horizon. */
  dusk: number;
  /** Night, 0 to 1: full once the sun is 12 degrees below the horizon. */
  night: number;
};

/**
 * How much dusk and night a gradient shows for a sun height. Full day from
 * 10 degrees up; the warm light grows as the sun nears the horizon, peaks
 * just above it and gives way to night through twilight, which ends with
 * the sun 12 degrees down.
 */
export function daylightFor(elevation: number): Daylight {
  const night = smooth(0, -12, elevation);
  const towardsHorizon = elevation >= 1 ? smooth(10, 1, elevation) : smooth(-10, 1, elevation);
  return { dusk: Math.round(towardsHorizon * 1000) / 1000, night: Math.round(night * 1000) / 1000 };
}

/** Daylight in Al Dhafra at a moment. */
export function daylightAt(at: Date): Daylight {
  return daylightFor(sunElevation(at));
}
