import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import type { EntrySummary } from "../shared/protocol.ts";
import { KEEPASS_COLUMNS, parseCsv, readKeepassCsv, toKeepassCsv } from "./csv.ts";
import { createDataExchange } from "./data.ts";
import { openDatabase } from "./db.ts";
import { parseKey } from "./keys.ts";
import { OpenError, createSealer } from "./seal.ts";
import { KeyMismatchError, VaultError, createVault, type VaultStore } from "./vault.ts";

const SECRET = "JBSWY3DPEHPK3PXP";

/** The VaultError a call throws (fails the test if it doesn't throw one). */
function refusal(fn: () => unknown): VaultError {
  try {
    fn();
  } catch (err) {
    if (err instanceof VaultError) return err;
    throw err;
  }
  throw new Error("expected a VaultError");
}

describe("keys", () => {
  it("reads 32 bytes of base64", () => {
    const encoded = randomBytes(32).toString("base64");
    expect(parseKey(`${encoded}\n`, "k").toString("base64")).toBe(encoded);
  });
  it.each([
    ["too short", randomBytes(16).toString("base64")],
    ["not base64", "x".repeat(43) + "!"],
    ["empty", ""],
  ])("refuses a key that is %s", (_why, text) => {
    expect(() => parseKey(text, "k")).toThrow(/32 random bytes/);
  });
});

describe("seal", () => {
  const sealer = createSealer(randomBytes(32));

  it("round-trips a value", () => {
    const value = { a: "pässwörd", n: [1, 2] };
    expect(sealer.open(sealer.seal(value, "ctx"), "ctx")).toEqual(value);
  });
  it("hides the plain text", () => {
    expect(Buffer.from(sealer.seal("hunter2-hunter2", "ctx")).includes("hunter2")).toBe(false);
  });
  it("uses a new IV every time", () => {
    expect(Buffer.from(sealer.seal("x", "ctx"))).not.toEqual(Buffer.from(sealer.seal("x", "ctx")));
  });
  it("refuses another context", () => {
    expect(() => sealer.open(sealer.seal("x", "entries.data:alice:1"), "entries.data:bob:1")).toThrow(OpenError);
  });
  it("refuses another key", () => {
    expect(() => createSealer(randomBytes(32)).open(sealer.seal("x", "ctx"), "ctx")).toThrow(OpenError);
  });
  it("refuses a changed byte", () => {
    const blob = sealer.seal("some value", "ctx");
    for (const at of [0, 5, blob.length - 20, blob.length - 1]) {
      const changed = Uint8Array.from(blob);
      changed[at]! ^= 1;
      expect(() => sealer.open(changed, "ctx")).toThrow(OpenError);
    }
  });
});

describe("vault", () => {
  let db: DatabaseSync;
  let key: Buffer;
  let vault: VaultStore;

  beforeEach(() => {
    db = openDatabase(":memory:");
    key = randomBytes(32);
    vault = createVault(db, createSealer(key));
  });

  const newEntry = (owner: string, fields: Record<string, unknown> = {}) =>
    vault.createEntry(owner, { groupId: null, title: "Mail", username: "me", password: "hunter2", ...fields });

  describe("the key check", () => {
    it("opens again with the same key", () => {
      expect(() => createVault(db, createSealer(key))).not.toThrow();
    });
    it("refuses another key", () => {
      expect(() => createVault(db, createSealer(randomBytes(32)))).toThrow(KeyMismatchError);
    });
  });

  describe("at rest", () => {
    it("stores nothing people typed in plain text", () => {
      const g = vault.createGroup("alice", { name: "Banking-Group", parentId: null });
      newEntry("alice", {
        groupId: g.id,
        title: "Bank-Title",
        username: "alice-user",
        password: "S3cret-Pa55",
        url: "https://bank.example",
        notes: "recovery-codes",
        totp: SECRET,
      });
      const dump = JSON.stringify(
        [...db.prepare("SELECT * FROM groups").all(), ...db.prepare("SELECT * FROM entries").all()],
        (_k, v: unknown) => (v instanceof Uint8Array ? Buffer.from(v).toString("latin1") : v),
      );
      for (const typed of [
        "Banking-Group",
        "Bank-Title",
        "alice-user",
        "S3cret-Pa55",
        "bank.example",
        "recovery",
        SECRET,
      ]) {
        expect(dump).not.toContain(typed);
      }
    });
    it("can't open a row copied to another user", () => {
      const e = newEntry("alice");
      db.prepare("UPDATE entries SET owner = 'mallory' WHERE id = ?").run(e.id);
      expect(() => vault.getEntry("mallory", e.id)).toThrow(OpenError);
    });
  });

  describe("owners", () => {
    it("sees only their own", () => {
      const g = vault.createGroup("alice", { name: "Work", parentId: null });
      const e = newEntry("alice", { groupId: g.id });
      expect(vault.load("bob")).toEqual({ groups: [], entries: [] });
      for (const fn of [
        () => vault.getEntry("bob", e.id),
        () => vault.updateEntry("bob", e.id, { title: "x" }),
        () => vault.deleteEntry("bob", e.id),
        () => vault.totpUri("bob", e.id),
        () => vault.updateGroup("bob", g.id, { name: "x" }),
        () => vault.deleteGroup("bob", g.id),
      ]) {
        expect(refusal(fn).status).toBe(404);
      }
    });
    it("can't put things in someone else's group", () => {
      const g = vault.createGroup("alice", { name: "Work", parentId: null });
      expect(refusal(() => newEntry("bob", { groupId: g.id })).status).toBe(400);
      expect(refusal(() => vault.createGroup("bob", { name: "Mine", parentId: g.id })).status).toBe(400);
    });
  });

  describe("entries", () => {
    it("lists entries without their secrets", () => {
      newEntry("alice", { notes: "private", totp: SECRET });
      const [summary] = vault.load("alice").entries;
      expect(summary).toMatchObject({ title: "Mail", username: "me", hasTotp: true, deletedAt: null });
      expect(JSON.stringify(summary)).not.toMatch(/hunter2|private|JBSW/);
    });
    it("returns the password and notes, and the TOTP without its secret", () => {
      const e = vault.getEntry("alice", newEntry("alice", { notes: "n", totp: SECRET }).id);
      expect(e).toMatchObject({ password: "hunter2", notes: "n" });
      expect(e.totp).toEqual({ issuer: "", label: "", algorithm: "SHA1", digits: 6, period: 30 });
    });
    it("changes only the fields sent, and counts revisions", () => {
      const e = newEntry("alice");
      const updated = vault.updateEntry("alice", e.id, { password: "new", rev: e.rev });
      expect(updated).toMatchObject({ title: "Mail", username: "me", password: "new", rev: e.rev + 1 });
    });
    it("refuses an edit based on an old revision", () => {
      const e = newEntry("alice");
      vault.updateEntry("alice", e.id, { title: "Elsewhere", rev: e.rev });
      const err = refusal(() => vault.updateEntry("alice", e.id, { title: "Here", rev: e.rev }));
      expect([err.status, err.code]).toEqual([409, "conflict"]);
      expect(vault.getEntry("alice", e.id).title).toBe("Elsewhere");
    });
    it("checks types and lengths", () => {
      expect(refusal(() => newEntry("alice", { title: 5 })).status).toBe(400);
      expect(refusal(() => newEntry("alice", { notes: "x".repeat(100_001) })).status).toBe(400);
      expect(refusal(() => vault.createEntry("alice", "not an object")).status).toBe(400);
    });
    it("sets, keeps and removes the TOTP", () => {
      const e = newEntry("alice");
      expect(
        vault.updateEntry("alice", e.id, { totp: `otpauth://totp/GitHub:me?secret=${SECRET}` }).totp,
      ).toMatchObject({
        issuer: "GitHub",
      });
      expect(vault.updateEntry("alice", e.id, { title: "Still" }).totp).toMatchObject({ issuer: "GitHub" });
      expect(vault.updateEntry("alice", e.id, { totp: null }).totp).toBeNull();
      expect(refusal(() => vault.updateEntry("alice", e.id, { totp: "not base32 1" })).message).toMatch(/base32/);
    });
    it("makes codes and links from the stored TOTP", async () => {
      const e = newEntry("alice", { totp: `otpauth://totp/x?secret=${SECRET}&digits=8` });
      const code = await vault.totpCode("alice", e.id, 59_000);
      expect(code).toEqual({ code: expect.stringMatching(/^\d{8}$/), period: 30, remaining: 1 });
      expect(vault.totpUri("alice", e.id)).toContain(`secret=${SECRET}`);
      const plain = newEntry("alice");
      await expect(vault.totpCode("alice", plain.id)).rejects.toMatchObject({ status: 404 });
    });
  });

  describe("recycle bin", () => {
    it("deletes to the bin, restores, and purges only from the bin", () => {
      const e = newEntry("alice");
      expect(refusal(() => vault.purgeEntry("alice", e.id)).code).toBe("not-in-bin");
      expect(vault.deleteEntry("alice", e.id).deletedAt).not.toBeNull();
      expect(vault.restoreEntry("alice", e.id).deletedAt).toBeNull();
      vault.deleteEntry("alice", e.id);
      vault.purgeEntry("alice", e.id);
      expect(vault.load("alice").entries).toEqual([]);
    });
    it("empties entries deleted more than 30 days ago", () => {
      const old = newEntry("alice", { title: "old" });
      const recent = newEntry("alice", { title: "recent" });
      vault.deleteEntry("alice", old.id);
      vault.deleteEntry("alice", recent.id);
      db.prepare("UPDATE entries SET deleted_at = ? WHERE id = ?").run("2020-01-01T00:00:00.000Z", old.id);
      expect(vault.purge()).toBe(1);
      expect(vault.load("alice").entries.map((e: EntrySummary) => e.title)).toEqual(["recent"]);
    });
  });

  describe("forgetOwners", () => {
    it("deletes the whole vault of users deleted from Heimdall 2, and nobody else's", () => {
      const top = vault.createGroup("bob", { name: "Top", parentId: null });
      const sub = vault.createGroup("bob", { name: "Sub", parentId: top.id });
      newEntry("bob", { groupId: sub.id, title: "in sub" });
      vault.deleteEntry("bob", newEntry("bob", { groupId: top.id, title: "in bin" }).id);
      newEntry("bob", { title: "at top" });
      const mine = vault.createGroup("alice", { name: "Mine", parentId: null });
      newEntry("alice", { groupId: mine.id, title: "kept" });

      expect(vault.lastDeletedSeq()).toBe(0);
      expect(vault.forgetOwners(["bob", "carol"], 4)).toEqual([{ owner: "bob", entries: 3, groups: 2 }]);
      expect(vault.lastDeletedSeq()).toBe(4);
      expect(vault.load("bob")).toEqual({ groups: [], entries: [] });
      const alice = vault.load("alice");
      expect(alice.groups.map((g) => g.name)).toEqual(["Mine"]);
      expect(alice.entries.map((e: EntrySummary) => e.title)).toEqual(["kept"]);
      expect(vault.forgetOwners(["bob"], 5)).toEqual([]);
      expect(vault.lastDeletedSeq()).toBe(5);
    });
  });

  describe("groups", () => {
    it("renames and moves, but never into itself", () => {
      const a = vault.createGroup("alice", { name: " A ", parentId: null });
      const b = vault.createGroup("alice", { name: "B", parentId: a.id });
      expect(a.name).toBe("A");
      expect(vault.updateGroup("alice", b.id, { name: "B2", parentId: null })).toMatchObject({
        name: "B2",
        parentId: null,
      });
      vault.updateGroup("alice", b.id, { parentId: a.id });
      expect(refusal(() => vault.updateGroup("alice", a.id, { parentId: b.id })).message).toMatch(/inside itself/);
      expect(refusal(() => vault.updateGroup("alice", a.id, { parentId: a.id })).message).toMatch(/inside itself/);
      expect(refusal(() => vault.updateGroup("alice", a.id, { name: "  " })).status).toBe(400);
    });
    it("deletes only empty groups, and lets go of entries in the bin", () => {
      const g = vault.createGroup("alice", { name: "G", parentId: null });
      const sub = vault.createGroup("alice", { name: "Sub", parentId: g.id });
      const e = newEntry("alice", { groupId: g.id });
      expect(refusal(() => vault.deleteGroup("alice", g.id)).code).toBe("not-empty");
      vault.deleteGroup("alice", sub.id);
      expect(refusal(() => vault.deleteGroup("alice", g.id)).code).toBe("not-empty");
      vault.deleteEntry("alice", e.id);
      vault.deleteGroup("alice", g.id);
      expect(vault.restoreEntry("alice", e.id)).toMatchObject({ groupId: null, deletedAt: null });
    });
  });

  describe("your data", () => {
    let data: ReturnType<typeof createDataExchange>;
    beforeEach(() => {
      data = createDataExchange(db, createSealer(key));
    });
    const exported = (owner = "alice") => structuredClone(data.exportData(owner));
    const apply = (file: unknown, owner = "alice", preview = false) => data.importData(owner, file, preview).summary;
    const titles = (owner = "alice") =>
      vault
        .load(owner)
        .entries.filter((e) => !e.deletedAt)
        .map((e) => e.title)
        .sort();

    function fill(owner: string) {
      const work = vault.createGroup(owner, { name: "Work", parentId: null });
      const servers = vault.createGroup(owner, { name: "Servers", parentId: work.id });
      vault.createGroup(owner, { name: "Empty", parentId: null });
      newEntry(owner, { groupId: servers.id, title: "db", totp: `otpauth://totp/Acme:me?secret=${SECRET}` });
      newEntry(owner, { title: "top" });
      vault.deleteEntry(owner, newEntry(owner, { title: "binned" }).id);
      return { work, servers };
    }

    it("exports groups nested with their entries, in plain text, without the bin; the same file changes nothing", () => {
      fill("alice");
      const file = exported();
      expect(file).toMatchObject({ format: "janus", version: 2, entries: [{ title: "top", password: "hunter2" }] });
      const work = file.groups.find((g) => g.name === "Work")!;
      expect(work.groups[0]).toMatchObject({ name: "Servers", entries: [{ title: "db" }] });
      expect(work.groups[0]!.entries[0]!.totp).toContain(SECRET);
      expect(apply(file)).toEqual({
        groups: { added: 0, changed: 0, deleted: 0, unchanged: 3 },
        entries: { added: 0, changed: 0, deleted: 0, unchanged: 2 },
      });
    });

    it("overwrites, moves, adds, bins and deletes as the file says; a preview changes nothing", () => {
      const { servers } = fill("alice");
      const file = exported();
      const work = file.groups.find((g) => g.name === "Work")!;
      const db_ = work.groups[0]!.entries[0]!;
      db_.password = "correct horse";
      db_.totp = null;
      file.entries = [db_, { title: "new", password: "x" } as never]; // db moves to the top; "top" goes
      work.groups = []; // Servers goes
      file.groups = file.groups.filter((g) => g.name !== "Empty");
      file.groups.push({ name: "Home", entries: [{ title: "wifi", password: "w" }], groups: [] } as never);

      expect(apply(file, "alice", true)).toEqual({
        groups: { added: 1, changed: 0, deleted: 2, unchanged: 1 },
        entries: { added: 2, changed: 1, deleted: 1, unchanged: 0 },
      });
      expect(titles()).toEqual(["db", "top"]);

      apply(file);
      expect(titles()).toEqual(["db", "new", "wifi"]);
      const v = vault.load("alice");
      expect(v.groups.map((g) => g.name).sort()).toEqual(["Home", "Work"]);
      expect(v.groups.some((g) => g.id === servers.id)).toBe(false);
      const dbEntry = vault.getEntry("alice", db_.id);
      expect(dbEntry).toMatchObject({ groupId: null, password: "correct horse", totp: null });
      // "top" is in the recycle bin, and an older file brings it back.
      expect(v.entries.find((e) => e.title === "top")!.deletedAt).not.toBeNull();
    });

    it("refuses a bad file whole, saying where, and someone else's ids", () => {
      fill("alice");
      let file = exported();
      file.entries[0]!.totp = "otpauth://totp/x?secret=1";
      expect(() => apply(file)).toThrow(/^entries\[0\]\.totp: .*base32/i);
      file = exported();
      file.groups[0]!.name = " ";
      expect(() => apply(file)).toThrow(/^groups\[0\]\.name: The group name is empty/);
      expect(() => apply(exported(), "bob")).toThrow(/belongs to someone else/);
      expect(() => apply({ format: "janus", version: 1, groups: [], entries: [] })).toThrow(/old backup/);
      expect(titles()).toEqual(["db", "top"]);
      expect(vault.load("bob")).toEqual({ groups: [], entries: [] });
    });

    describe("KeePassXC CSV", () => {
      const KEEPASS = [
        '"Group","Title","Username","Password","URL","Notes","TOTP","Icon","Last Modified","Created"',
        '"Passwords/Work/Servers","db","root","s3cr""et","https://db.example","line one\nline two","JBSWY3DPEHPK3PXP","0","2024-05-01T10:00:00Z","2024-01-01T09:00:00Z"',
        '"Passwords","Mail","me","hunter2","","","","0","2024-05-01T10:00:00Z","2024-01-01T09:00:00Z"',
        '"Passwords/Recycle Bin","old","x","y","","","","0","2024-05-01T10:00:00Z","2024-01-01T09:00:00Z"',
        "",
      ].join("\n");

      it("writes KeePassXC's columns, every field quoted", () => {
        fill("alice");
        const csv = toKeepassCsv(data.exportData("alice"));
        const rows = parseCsv(csv);
        expect(rows[0]).toEqual([...KEEPASS_COLUMNS]);
        expect(csv.split("\n")[0]).toBe(KEEPASS.split("\n")[0]);
        expect(rows.find((r) => r[1] === "db")).toEqual([
          "Root/Work/Servers",
          "db",
          "me",
          "hunter2",
          "",
          "",
          expect.stringContaining(SECRET),
          "0",
          expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/),
          expect.stringMatching(/Z$/),
        ]);
        expect(rows.find((r) => r[1] === "top")![0]).toBe("Root");
        expect(rows).toHaveLength(3);
      });

      it("reads KeePassXC's file: root name dropped, recycle bin skipped, quotes and line breaks kept", () => {
        const entries = readKeepassCsv(KEEPASS, 100);
        expect(entries.map((e) => [e.group, e.fields.title])).toEqual([
          [["Work", "Servers"], "db"],
          [[], "Mail"],
        ]);
        expect(entries[0]!.fields).toMatchObject({ password: 's3cr"et', notes: "line one\nline two" });
        expect(entries[0]!.totp).toMatchObject({ secret: SECRET });
        expect(entries[0]!.times.createdAt).toBe("2024-01-01T09:00:00.000Z");
      });

      it("adds only: a preview writes nothing, and the same file twice adds nothing", () => {
        vault.createGroup("bob", { name: "Work", parentId: null });
        const rows = readKeepassCsv(KEEPASS, 100);
        expect(data.addEntries("bob", rows, true).summary.entries).toEqual({
          added: 2,
          changed: 0,
          deleted: 0,
          unchanged: 0,
        });
        expect(vault.load("bob").entries).toEqual([]);
        expect(data.addEntries("bob", rows, false)).toEqual({
          preview: false,
          summary: {
            groups: { added: 1, changed: 0, deleted: 0, unchanged: 0 },
            entries: { added: 2, changed: 0, deleted: 0, unchanged: 0 },
          },
        });
        expect(data.addEntries("bob", rows, false).summary.entries).toMatchObject({ added: 0, unchanged: 2 });
      });

      it("round-trips through its own CSV", () => {
        fill("alice");
        const back = readKeepassCsv(toKeepassCsv(data.exportData("alice")), 100);
        data.addEntries("carol", back, false);
        expect(titles("carol")).toEqual(["db", "top"]);
        expect(data.addEntries("carol", back, false).summary.entries!.added).toBe(0);
      });

      it("refuses a bad row, saying which", () => {
        const bad = KEEPASS.replace("JBSWY3DPEHPK3PXP", "not base32!");
        expect(() => readKeepassCsv(bad, 100)).toThrow(/^row 2: /);
        expect(() => readKeepassCsv('"a","b"\n"1","2"\n', 100)).toThrow(/^row 1: this isn't KeePassXC's CSV/);
        expect(() => readKeepassCsv('"Title","Password"\n"x', 100)).toThrow(/never ends/);
      });
    });
  });
});
