import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";

// Codes, tokens and ids of Majlis rooms. Server only.

// The host's secret. The host's page keeps it; the database keeps only its
// SHA-256.
export function newHostToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

// The private Realtime topic of a room: 128 random bits, so it cannot be
// guessed. A phone learns it only by joining with the code.
export function newTopic(): string {
  return `majlis-${randomBytes(16).toString("base64url")}`;
}

// `count` different 6 digit codes.
export function candidateCodes(count: number): string[] {
  const codes = new Set<string>();
  while (codes.size < count) {
    codes.add(String(randomInt(0, 1_000_000)).padStart(6, "0"));
  }
  return [...codes];
}

export function newReaderId(): string {
  return randomUUID();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function isRoomCode(value: unknown): value is string {
  return typeof value === "string" && /^[0-9]{6}$/.test(value);
}

// Host tokens are 43 characters of base64url.
export function isHostToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}
