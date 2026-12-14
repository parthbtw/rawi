import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PieceSender, type JobResult, type ServiceStatus } from "@/lib/live/sender";
import { answer, FakeService } from "./fakeService";

let clock = 0;
let online = true;
let onlineListener: (() => void) | null = null;

function setup(settings = {}) {
  const service = new FakeService();
  const results: JobResult[] = [];
  const statuses: ServiceStatus[] = [];
  const sender = new PieceSender({
    transport: service,
    events: {
      result: (result) => results.push(result),
      status: (status) => statuses.push(status),
    },
    settings,
    now: () => clock,
    isOnline: () => online,
    onOnline: (listener) => {
      onlineListener = listener;
      return () => {
        onlineListener = null;
      };
    },
  });
  const add = (index: number, seconds = 3) =>
    sender.add({ index, audio: new Blob([`piece ${index}`]), seconds, queuedAt: clock });
  return { service, results, statuses, sender, add };
}

// Lets promise callbacks run, and moves the clock on.
async function wait(ms = 0) {
  clock += ms;
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => {
  vi.useFakeTimers();
  clock = 1_000;
  online = true;
  onlineListener = null;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("PieceSender", () => {
  it("asks /health first and sends nothing until the model has answered", async () => {
    const { service, statuses, add, sender } = setup();
    sender.warmUp();
    add(0);
    add(1);
    await wait();
    expect(service.healthCalls).toHaveLength(1);
    expect(service.transcribeCalls).toHaveLength(0);
    expect(statuses).toEqual(["waking"]);
    service.healthy();
    await wait();
    expect(statuses).toEqual(["waking", "ready"]);
    expect(sender.serviceModelId).toBe("test-model");
    expect(service.transcribeCalls.map((call) => call.name)).toEqual([
      "rawi-live-0.wav",
      "rawi-live-1.wav",
    ]);
  });

  it("keeps two pieces on their way at most and hands results back in order", async () => {
    const { service, results, add, sender } = setup();
    sender.warmUp();
    service.healthy();
    await wait();
    add(0);
    add(1);
    add(2);
    await wait();
    expect(service.transcribeCalls).toHaveLength(2);
    answer(service.transcribeCalls[1], "الثاني");
    await wait();
    // The second answer waits for the first.
    expect(results).toHaveLength(0);
    expect(service.transcribeCalls).toHaveLength(3);
    answer(service.transcribeCalls[0], "الأول");
    await wait();
    expect(results.map((result) => result.job.index)).toEqual([0, 1]);
    answer(service.transcribeCalls[2], "الثالث");
    await wait();
    expect(results.map((result) => result.job.index)).toEqual([0, 1, 2]);
    expect(results.every((result) => result.ok)).toBe(true);
    expect(sender.pendingCount).toBe(0);
  });

  it("times each piece from hand-over to answer", async () => {
    const { service, results, add, sender } = setup();
    sender.warmUp();
    service.healthy();
    await wait();
    add(0);
    await wait(10);
    await wait(700);
    answer(service.transcribeCalls[0], "مرحبا");
    await wait();
    const timing = results[0].timing;
    expect(timing.queuedAt).toBe(1_000);
    expect(timing.sentAt).toBe(1_000);
    expect(timing.answeredAt).toBe(1_710);
    expect(timing.attempts).toBe(1);
    expect(timing.waited).toBe(false);
  });

  it("holds pieces while offline and sends them again when the browser is back online", async () => {
    const { service, results, statuses, add, sender } = setup();
    sender.warmUp();
    service.healthy();
    await wait();
    add(0);
    await wait();
    online = false;
    service.transcribeCalls[0].resolve({ ok: false, code: "network" });
    await wait();
    add(1);
    await wait();
    expect(statuses.at(-1)).toBe("offline");
    expect(service.transcribeCalls).toHaveLength(1);
    online = true;
    onlineListener?.();
    await wait();
    expect(service.healthCalls).toHaveLength(2);
    service.healthy();
    await wait();
    expect(service.transcribeCalls).toHaveLength(3);
    answer(service.transcribeCalls[1], "واحد");
    answer(service.transcribeCalls[2], "اثنين");
    await wait();
    expect(results.map((result) => [result.job.index, result.ok])).toEqual([
      [0, true],
      [1, true],
    ]);
    expect(results[0].timing.attempts).toBe(2);
    expect(results[0].timing.waited).toBe(true);
    expect(results[1].timing.waited).toBe(true);
  });

  it("keeps trying while offline even if the online event never comes", async () => {
    const { service, statuses, add, sender } = setup();
    online = false;
    sender.warmUp();
    add(0);
    await wait();
    expect(statuses).toEqual(["offline"]);
    expect(service.healthCalls).toHaveLength(0);
    online = true;
    await wait(1_000);
    expect(service.healthCalls).toHaveLength(1);
  });

  it("asks the service again with growing pauses while it cannot be reached", async () => {
    const { service, statuses, add, sender } = setup();
    sender.warmUp();
    add(0);
    service.healthFails("network");
    await wait();
    expect(statuses.at(-1)).toBe("unreachable");
    await wait(999);
    expect(service.healthCalls).toHaveLength(1);
    await wait(1);
    expect(service.healthCalls).toHaveLength(2);
    service.healthFails("network");
    await wait(1_999);
    expect(service.healthCalls).toHaveLength(2);
    await wait(1);
    expect(service.healthCalls).toHaveLength(3);
    service.healthy();
    await wait();
    expect(statuses.at(-1)).toBe("ready");
    expect(service.transcribeCalls).toHaveLength(1);
  });

  it("asks again at once while a sleeping model is still waking", async () => {
    const { service, statuses, sender } = setup();
    sender.warmUp();
    service.healthFails("timeout");
    await wait();
    expect(service.healthCalls).toHaveLength(2);
    expect(statuses).toEqual(["waking"]);
  });

  it("says so when the model cannot load", async () => {
    const { service, statuses, sender } = setup();
    sender.warmUp();
    service.healthFails("unavailable");
    await wait();
    expect(statuses).toEqual(["waking", "unavailable"]);
  });

  it("gives up at once a piece the service refuses for good", async () => {
    const { service, results, add, sender } = setup();
    sender.warmUp();
    service.healthy();
    await wait();
    add(0);
    await wait();
    service.transcribeCalls[0].resolve({ ok: false, code: "unsupported_audio" });
    await wait(5_000);
    expect(service.transcribeCalls).toHaveLength(1);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ ok: false, reason: "unsupported_audio" });
  });

  it("tries a piece three times in all after server errors", async () => {
    const { service, results, add, sender } = setup();
    sender.warmUp();
    service.healthy();
    await wait();
    add(0);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await wait(1_000);
      expect(service.transcribeCalls).toHaveLength(attempt + 1);
      service.transcribeCalls[attempt].resolve({ ok: false, code: "internal_error" });
    }
    await wait(5_000);
    expect(service.transcribeCalls).toHaveLength(3);
    expect(results[0]).toMatchObject({ ok: false, reason: "internal_error" });
    expect(results[0].timing.attempts).toBe(3);
  });

  it("re-asks /health when a piece was cut off by a waking model", async () => {
    const { service, statuses, add, sender } = setup();
    sender.warmUp();
    service.healthy();
    await wait();
    add(0);
    await wait();
    service.transcribeCalls[0].resolve({ ok: false, code: "timeout" });
    await wait();
    expect(statuses.at(-1)).toBe("waking");
    expect(service.healthCalls).toHaveLength(2);
    service.healthy();
    await wait();
    expect(service.transcribeCalls).toHaveLength(2);
  });

  it("counts every piece not shown yet as waited once the service goes down", async () => {
    const { service, results, statuses, add, sender } = setup();
    sender.warmUp();
    service.healthy();
    await wait();
    add(0);
    add(1);
    add(2);
    await wait();
    // Pieces 0 and 1 are on their way, piece 2 waits its turn.
    expect(service.transcribeCalls).toHaveLength(2);
    service.transcribeCalls[0].resolve({ ok: false, code: "timeout" });
    await wait();
    expect(statuses.at(-1)).toBe("waking");
    // Piece 1 comes back, but shows only after piece 0.
    answer(service.transcribeCalls[1], "اثنين");
    await wait();
    expect(results).toEqual([]);
    service.healthy();
    await wait();
    expect(service.transcribeCalls.slice(2).map((call) => call.name)).toEqual([
      "rawi-live-0.wav",
      "rawi-live-2.wav",
    ]);
    answer(service.transcribeCalls[2], "واحد");
    answer(service.transcribeCalls[3], "ثلاثة");
    await wait();
    expect(results.map((result) => [result.job.index, result.ok, result.timing.waited])).toEqual([
      [0, true, true],
      [1, true, true],
      [2, true, true],
    ]);
  });

  it("wakes the model again before sending after a long quiet spell", async () => {
    const { service, results, statuses, add, sender } = setup();
    sender.warmUp();
    service.healthy();
    await wait();
    add(0);
    await wait();
    answer(service.transcribeCalls[0], "قبل");
    await wait();
    await wait(5 * 60 * 1000);
    add(1);
    await wait();
    expect(statuses.at(-1)).toBe("waking");
    expect(service.healthCalls).toHaveLength(2);
    expect(service.transcribeCalls).toHaveLength(1);
    service.healthy();
    await wait();
    answer(service.transcribeCalls[1], "بعد");
    await wait();
    expect(results[1].timing.waited).toBe(true);
  });

  it("gives up the oldest waiting piece when too much audio waits", async () => {
    const { results, add } = setup({ maxQueuedSeconds: 20 });
    online = false;
    add(0, 12);
    add(1, 12);
    add(2, 12);
    await wait();
    expect(results.map((result) => [result.job.index, result.ok ? "ok" : result.reason])).toEqual([
      [0, "queue_full"],
      [1, "queue_full"],
    ]);
  });

  it("waits for the last answers when stopping, up to a deadline", async () => {
    const { service, results, add, sender } = setup();
    sender.warmUp();
    service.healthy();
    await wait();
    add(0);
    add(1);
    await wait();
    let drained = false;
    void sender.drain(10_000).then(() => {
      drained = true;
    });
    answer(service.transcribeCalls[0], "تم");
    await wait(9_999);
    expect(drained).toBe(false);
    await wait(1);
    expect(drained).toBe(true);
    expect(results.map((result) => (result.ok ? "ok" : result.reason))).toEqual(["ok", "stopped"]);
    expect(service.transcribeCalls[1].signal.aborted).toBe(true);
  });

  it("stops everything when closed", async () => {
    const { service, results, add, sender } = setup();
    sender.warmUp();
    add(0);
    sender.close();
    await wait(60_000);
    expect(service.healthCalls[0].signal.aborted).toBe(true);
    expect(results).toHaveLength(0);
    expect(onlineListener).toBeNull();
  });
});
