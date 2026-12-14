import { afterEach, describe, expect, it } from "vitest";
import {
  microphonePermission,
  watchMicrophonePermission,
  type MicrophonePermission,
} from "@/lib/live/permission";

class FakeStatus extends EventTarget {
  state: string;

  constructor(state: string) {
    super();
    this.state = state;
  }

  change(state: string) {
    this.state = state;
    this.dispatchEvent(new Event("change"));
  }
}

function givePermissions(query: (descriptor: { name: string }) => Promise<unknown>) {
  Object.defineProperty(navigator, "permissions", { configurable: true, value: { query } });
}

async function settle() {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

afterEach(() => {
  Reflect.deleteProperty(navigator, "permissions");
});

describe("microphonePermission", () => {
  it("reads the browser's answer for the microphone", async () => {
    const names: string[] = [];
    givePermissions(async ({ name }) => {
      names.push(name);
      return new FakeStatus("denied");
    });
    expect(await microphonePermission()).toBe("denied");
    expect(names).toEqual(["microphone"]);
  });

  it("is unknown where the browser cannot answer", async () => {
    expect(await microphonePermission()).toBe("unknown");
    givePermissions(async () => {
      throw new TypeError("microphone is not a valid permission name");
    });
    expect(await microphonePermission()).toBe("unknown");
    givePermissions(async () => new FakeStatus("something new"));
    expect(await microphonePermission()).toBe("unknown");
  });
});

describe("watchMicrophonePermission", () => {
  it("tells the answer, then each change, until it is stopped", async () => {
    const status = new FakeStatus("prompt");
    givePermissions(async () => status);
    const seen: MicrophonePermission[] = [];
    const stop = watchMicrophonePermission((permission) => seen.push(permission));
    await settle();
    expect(seen).toEqual(["prompt"]);
    status.change("granted");
    expect(seen).toEqual(["prompt", "granted"]);
    stop();
    status.change("denied");
    expect(seen).toEqual(["prompt", "granted"]);
  });

  it("says nothing when stopped before the browser answered", async () => {
    givePermissions(async () => new FakeStatus("granted"));
    const seen: MicrophonePermission[] = [];
    const stop = watchMicrophonePermission((permission) => seen.push(permission));
    stop();
    await settle();
    expect(seen).toEqual([]);
  });
});
