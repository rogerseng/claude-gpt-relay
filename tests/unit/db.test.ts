import { describe, expect, it, vi } from "vitest";
import { DbTimeout, inOrder, readQuery, withTimeout, writeQuery } from "@/lib/db";
import { RelayError } from "@/lib/errors";

const never = () => new Promise<never>(() => {});
const dropped = () => Object.assign(new Error("connection reset"), { code: "ECONNRESET" });

describe("withTimeout", () => {
  it("passes results through", async () => {
    await expect(withTimeout(Promise.resolve(7), 50)).resolves.toBe(7);
  });
  it("rejects with DbTimeout when too slow", async () => {
    await expect(withTimeout(never(), 20)).rejects.toBeInstanceOf(DbTimeout);
  });
});

describe("readQuery", () => {
  it("retries once after a dropped connection", async () => {
    const make = vi.fn().mockRejectedValueOnce(dropped()).mockResolvedValueOnce("rows");
    await expect(readQuery(make, 50)).resolves.toBe("rows");
    expect(make).toHaveBeenCalledTimes(2);
  });

  it("says the database is busy after two transient failures", async () => {
    const make = vi.fn().mockImplementation(never);
    await expect(readQuery(make, 20)).rejects.toMatchObject({ status: 503, code: "db_busy" });
    expect(make).toHaveBeenCalledTimes(2);
  });

  it("does not retry a real query error", async () => {
    const bad = Object.assign(new Error("syntax error"), { code: "42601" });
    const make = vi.fn().mockRejectedValue(bad);
    await expect(readQuery(make, 50)).rejects.toBe(bad);
    expect(make).toHaveBeenCalledTimes(1);
  });
});

describe("writeQuery", () => {
  it("never retries, and says a timed-out write may have gone through", async () => {
    await expect(writeQuery(never(), 20)).rejects.toMatchObject({ status: 503, code: "db_unconfirmed" });
  });
  it("passes other errors through", async () => {
    const bad = Object.assign(new Error("duplicate key"), { code: "23505" });
    await expect(writeQuery(Promise.reject(bad), 50)).rejects.toBe(bad);
  });
});

describe("inOrder", () => {
  it("runs queries one after another and keeps their order", async () => {
    const log: string[] = [];
    const lazy = (name: string, ms: number) => ({
      then(resolve: (v: string) => void) {
        log.push(`start ${name}`);
        setTimeout(() => {
          log.push(`end ${name}`);
          resolve(name);
        }, ms);
      },
    });
    const out = await inOrder([lazy("a", 20), lazy("b", 1)] as const);
    expect(out).toEqual(["a", "b"]);
    expect(log).toEqual(["start a", "end a", "start b", "end b"]);
  });

  it("turns a hang into db_busy", async () => {
    vi.useFakeTimers();
    const p = inOrder([never()]);
    const check = expect(p).rejects.toBeInstanceOf(RelayError);
    await vi.advanceTimersByTimeAsync(10001);
    await check;
    vi.useRealTimers();
  });
});
