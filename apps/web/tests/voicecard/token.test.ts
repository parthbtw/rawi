// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  hashOwnerToken,
  isOwnerToken,
  newOwnerToken,
  ownerTokenFrom,
} from "@/lib/voicecard/token";

function withAuthorization(value: string | null): Request {
  const headers: Record<string, string> = {};
  if (value !== null) headers.authorization = value;
  return new Request("https://rawi.example/api/cards/x", { method: "DELETE", headers });
}

describe("owner tokens", () => {
  it("are 43 characters of base64url and differ every time", () => {
    const tokens = new Set(Array.from({ length: 50 }, () => newOwnerToken()));
    expect(tokens.size).toBe(50);
    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(isOwnerToken(token)).toBe(true);
    }
  });

  it("are stored only as their SHA-256 in hex", async () => {
    // The SHA-256 test vector for "abc" from FIPS 180-2.
    expect(await hashOwnerToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    const token = newOwnerToken();
    const hash = await hashOwnerToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token);
    expect(await hashOwnerToken(token)).toBe(hash);
  });

  it("are read from an Authorization header with the Bearer scheme only", () => {
    const token = newOwnerToken();
    expect(ownerTokenFrom(withAuthorization(`Bearer ${token}`))).toBe(token);
    expect(ownerTokenFrom(withAuthorization(`bearer ${token}`))).toBe(token);
    expect(ownerTokenFrom(withAuthorization(null))).toBeNull();
    expect(ownerTokenFrom(withAuthorization(`Basic ${token}`))).toBeNull();
    expect(ownerTokenFrom(withAuthorization(`Bearer ${token}x`))).toBeNull();
    expect(ownerTokenFrom(withAuthorization(`Bearer ${token.slice(1)}`))).toBeNull();
    expect(ownerTokenFrom(withAuthorization(`Bearer ${token} ${token}`))).toBeNull();
    expect(isOwnerToken(`${token.slice(0, 42)}=`)).toBe(false);
    expect(isOwnerToken(42)).toBe(false);
  });
});
