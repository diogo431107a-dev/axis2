import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "./db.ts";
import { createSealer } from "./seal.ts";
import { strengthRater } from "./strength.ts";
import { createVault, type VaultStore } from "./vault.ts";

const STRONG = "v8$Kq!zR2m#Wx7Lp";

describe("strength", () => {
  it("tells passwords guessed at once from weak and strong ones", async () => {
    const rate = await strengthRater();
    for (const p of ["admin", "1234", "senha123", "P@ssw0rd!", "flamengo2019", "15/03/1985"]) {
      expect(rate(p, []), p).toBe("critical");
    }
    for (const p of ["Tr0ub4dour&3", "k3Hq9zPw"]) expect(rate(p, []), p).toBe("weak");
    for (const p of [STRONG, "correct horse battery staple", STRONG.repeat(600)]) expect(rate(p, []), p).toBeNull();
  });
  it("counts the username as known", async () => {
    const rate = await strengthRater();
    expect(rate("zyxomma-quoll", [])).not.toBe("critical");
    expect(rate("zyxomma-quoll", ["zyxomma-quoll"])).toBe("critical");
  });
});

describe("security", () => {
  let vault: VaultStore;
  const add = (user: string, title: string, password: string, more: object = {}) =>
    vault.createEntry(user, { groupId: null, title, password, username: "ana", url: `${title}.com`, ...more }).id;

  beforeEach(() => {
    vault = createVault(openDatabase(":memory:"), createSealer(randomBytes(32)));
  });

  it("lists weak and reused passwords, and never a password", async () => {
    const weak = add("alice", "a", "senha123");
    const one = add("alice", "b", STRONG);
    const two = add("alice", "c", STRONG);
    add("alice", "d", `${STRONG}2`);
    add("alice", "e", "");
    add("alice", "f", "");
    const report = await vault.security("alice");
    expect(report.checked).toBe(4);
    expect(report.entries).toHaveLength(3);
    expect(report.entries).toContainEqual({ id: weak, strength: "critical", reuse: null });
    const reuse = report.entries.filter((e) => e.reuse !== null);
    expect(reuse.map((e) => e.id).sort()).toEqual([one, two].sort());
    expect(new Set(reuse.map((e) => e.reuse)).size).toBe(1);
    expect(JSON.stringify(report)).not.toMatch(/senha|Kq!/);
  });

  it("copies of one account aren't reuse, until another account has the password too", async () => {
    add("alice", "x", STRONG, { url: "https://www.site.com/login" });
    add("alice", "y", STRONG, { url: "site.com", username: "ANA" });
    add("alice", "Router", `${STRONG}r`, { url: "" });
    add("alice", "router", `${STRONG}r`, { url: "" });
    expect((await vault.security("alice")).entries).toEqual([]);
    add("alice", "z", STRONG, { url: "site.com", username: "bia" });
    expect((await vault.security("alice")).entries).toHaveLength(3);
  });

  it("covers the user's own entries, without the recycle bin, and follows changes", async () => {
    const group = vault.createGroup("bob", { name: "g", parentId: null }).id;
    vault.putShare("bob", group, "alice", "write");
    add("bob", "b", "senha123", { groupId: group });
    const id = add("alice", "a", "senha123");
    expect((await vault.security("alice")).entries).toEqual([{ id, strength: "critical", reuse: null }]);
    vault.updateEntry("alice", id, { password: STRONG });
    expect((await vault.security("alice")).entries).toEqual([]);
    vault.updateEntry("alice", id, { password: "admin" });
    vault.deleteEntry("alice", id);
    expect(await vault.security("alice")).toEqual({ checked: 0, entries: [] });
    // What alice adds to bob's group is bob's to look after.
    add("alice", "c", "admin", { groupId: group });
    expect((await vault.security("alice")).checked).toBe(0);
    expect((await vault.security("bob")).checked).toBe(2);
  });
});
