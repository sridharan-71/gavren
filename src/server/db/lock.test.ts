import { describe, it, expect } from "vitest";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { openPglite } from "./client";

describe("local database lock", () => {
  it("refuses to open a data folder held by another live process, and releases its own lock on close", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "gavren-lock-"));
    const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 20000)"]);
    try {
      await writeFile(path.join(dir, ".gavren.lock"), String(other.pid));
      await expect(openPglite(dir)).rejects.toThrow(/in use by another process/);
    } finally { other.kill(); }
    await new Promise((r) => other.once("exit", r));
    const db = await openPglite(dir); // stale lock from a dead process is taken over
    expect((await readFile(path.join(dir, ".gavren.lock"), "utf8")).trim()).toBe(String(process.pid));
    await db.close();
    expect(existsSync(path.join(dir, ".gavren.lock"))).toBe(false);
  }, 60000);
});
