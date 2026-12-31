import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { LIMITS, type Entry, type EntrySummary } from "../shared/protocol.ts";
import { KEEPASS_COLUMNS, parseCsv, readKeepassCsv, toKeepassCsv } from "./csv.ts";
import { createDataExchange, type JanusFile } from "./data.ts";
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
  it("round-trips bytes exactly, empty ones too", () => {
    for (const bytes of [randomBytes(1000), Buffer.alloc(0)]) {
      expect(sealer.openBytes(sealer.sealBytes(bytes, "ctx"), "ctx").equals(bytes)).toBe(true);
    }
    expect(() => sealer.openBytes(sealer.sealBytes(randomBytes(9), "ctx"), "other")).toThrow(OpenError);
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

  describe("attachments", () => {
    /** Every byte value: nothing on the way may treat a file as text. */
    const BINARY = Buffer.from(Array.from({ length: 512 }, (_, i) => i % 256));
    const b64 = (bytes: Buffer) => bytes.toString("base64");
    const file = (name: string, bytes: Buffer = BINARY) => ({ name, data: b64(bytes) });
    const rows = () => (db.prepare("SELECT count(*) AS n FROM attachments").get() as { n: number }).n;
    const names = (e: Entry) => e.files.map((f) => f.name);

    it("keeps a file byte for byte, and lists it without its contents", () => {
      const e = newEntry("alice", { attachments: { add: [file("id.der"), file("empty", Buffer.alloc(0))] } });
      expect(e.files).toMatchObject([
        { name: "id.der", size: 512, ssh: null },
        { name: "empty", size: 0, ssh: null },
      ]);
      expect(JSON.stringify(e)).not.toContain(b64(BINARY));
      const got = vault.attachment("alice", e.id, e.files[0]!.id);
      expect(got.name).toBe("id.der");
      expect(got.bytes.equals(BINARY)).toBe(true);
      expect(vault.load("alice").entries[0]!.attachments).toBe(2);
      expect(newEntry("alice").attachments).toBe(0);
    });

    it("recognises an SSH key", () => {
      const blob = Buffer.concat([
        Buffer.from([0, 0, 0, 11]),
        Buffer.from("ssh-ed25519"),
        Buffer.from([0, 0, 0, 32]),
        randomBytes(32),
      ]);
      const line = `ssh-ed25519 ${b64(blob)} me`;
      const e = newEntry("alice", { attachments: { add: [file("id.pub", Buffer.from(`${line}\n`))] } });
      expect(e.files[0]!.ssh).toMatchObject({ kind: "public", type: "ED25519", publicKey: line });
    });

    it("stores neither names nor contents in plain text", () => {
      newEntry("alice", { attachments: { add: [file("secret-name", Buffer.from("secret-contents"))] } });
      const row = db.prepare("SELECT meta, data FROM attachments").get() as Record<string, Uint8Array>;
      for (const blob of Object.values(row)) expect(Buffer.from(blob).includes("secret")).toBe(false);
    });

    it("adds and removes with the entry's other changes, and keeps the rest", () => {
      const e = newEntry("alice", { attachments: { add: [file("a"), file("b")] } });
      const changes = { attachments: { add: [file("c")], remove: [e.files[0]!.id, "gone-already"] } };
      const after = vault.updateEntry("alice", e.id, { rev: e.rev, title: "New", ...changes });
      expect(after).toMatchObject({ title: "New", attachments: 2, rev: e.rev + 1 });
      expect(names(after)).toEqual(["b", "c"]);
      expect(refusal(() => vault.updateEntry("alice", e.id, { rev: e.rev, ...changes })).code).toBe("conflict");
      expect(names(vault.updateEntry("alice", e.id, { title: "Again" }))).toEqual(["b", "c"]);
      expect(rows()).toBe(2);
    });

    it("is another user's to neither see, remove nor add to", () => {
      const e = newEntry("alice", { attachments: { add: [file("a")] } });
      const id = e.files[0]!.id;
      const mine = newEntry("bob");
      expect(refusal(() => vault.attachment("bob", e.id, id)).status).toBe(404);
      expect(refusal(() => vault.attachment("bob", mine.id, id)).status).toBe(404);
      expect(refusal(() => vault.updateEntry("bob", e.id, { attachments: { remove: [id] } })).status).toBe(404);
      vault.updateEntry("bob", mine.id, { attachments: { remove: [id] } });
      expect(vault.attachment("alice", e.id, id).bytes.equals(BINARY)).toBe(true);
    });

    it("refuses bad names and contents, changing nothing", () => {
      const e = newEntry("alice");
      const add = (f: unknown) => () => vault.updateEntry("alice", e.id, { title: "x", attachments: { add: [f] } });
      for (const name of ["", "  ", "a/b", "a\\b", "a\nb", "\ud800", "x".repeat(256), 5, undefined]) {
        expect(refusal(add({ name, data: "" })).code).toBe("invalid");
      }
      for (const data of ["AAA", "AA==x", "A A=", "AB==", "_-8=", 5, undefined]) {
        expect(refusal(add({ name: "a", data })).code).toBe("invalid");
      }
      for (const attachments of [[], null, { add: {} }, { add: [1] }, { remove: "x" }, { remove: [1] }]) {
        expect(refusal(() => vault.updateEntry("alice", e.id, { attachments })).code).toBe("invalid");
      }
      expect(vault.getEntry("alice", e.id)).toMatchObject({ title: "Mail", rev: 1, attachments: 0 });
    });

    it("holds to the limits, changing nothing over them", () => {
      const big = file("big", Buffer.alloc(LIMITS.fileBytes, 7));
      const e = newEntry("alice");
      const add = (add: unknown[]) => () => vault.updateEntry("alice", e.id, { title: "x", attachments: { add } });
      expect(refusal(add([file("huge", Buffer.alloc(LIMITS.fileBytes + 1))])).message).toMatch(/bigger than 1 MB/);
      expect(refusal(add(Array(6).fill(big))).message).toMatch(/5 MB together/);
      expect(refusal(add(Array(21).fill(file("s")))).message).toMatch(/at most 20 attachments/);
      expect(vault.getEntry("alice", e.id)).toMatchObject({ title: "Mail", rev: 1, attachments: 0 });

      const full = [1, 2, 3, 4].map(() => newEntry("alice", { attachments: { add: Array(5).fill(big) } }));
      vault.deleteEntry("alice", full[0]!.id); // the recycle bin counts
      expect(refusal(add([file("s")])).message).toMatch(/20 MB in all/);
      newEntry("bob", { attachments: { add: [big] } });
      vault.purgeEntry("alice", full[0]!.id);
      expect(add([file("s")])().attachments).toBe(1);
    });

    it("goes to the bin and back with its entry, and is gone once that is", () => {
      const e = newEntry("alice", { attachments: { add: [file("a")] } });
      expect(vault.deleteEntry("alice", e.id).attachments).toBe(1);
      expect(vault.restoreEntry("alice", e.id).attachments).toBe(1);
      vault.deleteEntry("alice", e.id);
      vault.purgeEntry("alice", e.id);
      expect(rows()).toBe(0);

      const old = newEntry("alice", { attachments: { add: [file("a")] } });
      vault.deleteEntry("alice", old.id);
      vault.purge(Date.now() + 31 * 24 * 60 * 60_000);
      expect(rows()).toBe(0);

      newEntry("bob", { attachments: { add: [file("b")] } });
      newEntry("alice", { attachments: { add: [file("a")] } });
      vault.forgetOwners(["bob"], 1);
      expect(db.prepare("SELECT owner FROM attachments").all()).toEqual([{ owner: "alice" }]);
    });

    it("comes to a database from before attachments, keeping its entries", () => {
      const path = join(mkdtempSync(join(tmpdir(), "janus-")), "janus.db");
      try {
        let old = openDatabase(path);
        const e = createVault(old, createSealer(key)).createEntry("alice", { groupId: null, title: "Old" });
        old.exec("DROP TABLE group_shares; DROP INDEX groups_parent; DROP TABLE attachments; PRAGMA user_version = 1");
        old.close();
        old = openDatabase(path);
        const again = createVault(old, createSealer(key));
        expect(again.getEntry("alice", e.id)).toMatchObject({ title: "Old", attachments: 0, files: [] });
        again.updateEntry("alice", e.id, { attachments: { add: [file("a")] } });
        expect(again.load("alice").entries[0]!.attachments).toBe(1);
        old.close();
      } finally {
        rmSync(dirname(path), { recursive: true });
      }
    });

    describe("in your data", () => {
      let data: ReturnType<typeof createDataExchange>;
      beforeEach(() => {
        data = createDataExchange(db, createSealer(key));
      });
      const exported = () => structuredClone(data.exportData("alice"));
      const apply = (f: unknown, preview = false) =>
        data.importData("alice", f, preview).summary.attachments as unknown;
      const counts = (added: number, changed: number, deleted: number, unchanged: number) => ({
        added,
        changed,
        deleted,
        unchanged,
      });
      const entry = (f: JanusFile, title: string) => f.entries.find((e) => e.title === title)!;

      it("exports contents, and the same file changes nothing", () => {
        const e = newEntry("alice", { attachments: { add: [file("a")] } });
        const f = exported();
        expect(f.entries[0]!.attachments).toEqual([{ id: e.files[0]!.id, name: "a", size: 512, data: b64(BINARY) }]);
        expect(apply(f)).toEqual(counts(0, 0, 0, 1));
        expect(vault.getEntry("alice", e.id).rev).toBe(e.rev);
        expect(data.exportData("alice", { attachments: false }).entries[0]!.attachments).toEqual([]);
      });

      it("keeps the attachments of an entry that doesn't list any; an empty list deletes them", () => {
        const e = newEntry("alice", { attachments: { add: [file("a")] } });
        const f = exported();
        delete (f.entries[0] as Partial<JanusFile["entries"][0]>).attachments;
        f.entries[0]!.title = "Renamed";
        expect(apply(f)).toEqual(counts(0, 0, 0, 0));
        expect(vault.getEntry("alice", e.id)).toMatchObject({ title: "Renamed", attachments: 1 });
        f.entries[0]!.attachments = [];
        expect(apply(f, true)).toEqual(counts(0, 0, 1, 0));
        expect(vault.getEntry("alice", e.id).attachments).toBe(1);
        apply(f);
        expect(vault.getEntry("alice", e.id)).toMatchObject({ attachments: 0, rev: e.rev + 2 });
      });

      it("renames, replaces, moves, adds and deletes; a preview does none of it", () => {
        const one = newEntry("alice", {
          title: "one",
          attachments: { add: ["rename", "replace", "move", "delete", "same"].map((n) => file(n)) },
        });
        const two = newEntry("alice", { title: "two" });
        const f = exported();
        const files = entry(f, "one").attachments;
        files[0] = { id: files[0]!.id, name: "renamed" } as never; // no data: as it is
        files[1]!.data = b64(Buffer.from("other"));
        entry(f, "two").attachments = [files[2]!, { name: "new", data: b64(Buffer.from("new")) } as never];
        entry(f, "one").attachments = [files[0]!, files[1]!, files[4]!];
        f.entries.push({ title: "three", attachments: [{ name: "key", data: "AAAA" }] } as never);

        const expected = counts(2, 3, 1, 1);
        expect(apply(f, true)).toEqual(expected);
        expect(names(vault.getEntry("alice", one.id))).toHaveLength(5);
        expect(apply(f)).toEqual(expected);

        const after = vault.getEntry("alice", one.id);
        expect(names(after)).toEqual(["renamed", "replace", "same"]);
        expect(after.rev).toBe(one.rev + 1);
        const contents = after.files.map((x) => vault.attachment("alice", one.id, x.id).bytes);
        expect(contents[0]!.equals(BINARY)).toBe(true);
        expect(contents[1]!.toString()).toBe("other");
        const other = vault.getEntry("alice", two.id);
        expect(names(other)).toEqual(["move", "new"]);
        expect(other.rev).toBe(two.rev + 1);
        const three = vault.load("alice").entries.find((e) => e.title === "three")!;
        expect(three).toMatchObject({ attachments: 1, rev: 1 });
      });

      it("brings an entry back from the bin with its attachments, deleted ones too", () => {
        const e = newEntry("alice", { attachments: { add: [file("a"), file("b")] } });
        const f = exported();
        vault.updateEntry("alice", e.id, { attachments: { remove: [e.files[0]!.id] } });
        vault.deleteEntry("alice", e.id);
        expect(apply(f)).toEqual(counts(1, 0, 0, 1));
        expect(names(vault.getEntry("alice", e.id)).sort()).toEqual(["a", "b"]);
        // Left out of the file, the entry goes to the bin with its attachments.
        expect(apply({ ...f, entries: [] })).toEqual(counts(0, 0, 0, 0));
        expect(vault.load("alice").entries[0]).toMatchObject({ attachments: 2, deletedAt: expect.any(String) });
      });

      it("refuses a new attachment without contents, bad ones, someone else's id, and too many", () => {
        newEntry("alice", { attachments: { add: [file("a")] } });
        const theirs = newEntry("bob", { attachments: { add: [file("b")] } }).files[0]!.id;
        const refused = (attachments: unknown) => {
          const f = exported();
          f.entries[0]!.attachments = attachments as never;
          return expect(() => apply(f));
        };
        refused([{ name: "x" }]).toThrow(/^entries\[0\]\.attachments\[0\]\.data: is missing/);
        refused([{ name: "x", data: "A" }]).toThrow(/^entries\[0\]\.attachments\[0\]\.data: .*base64/);
        refused([{ name: "", data: "" }]).toThrow(/^entries\[0\]\.attachments\[0\]\.name: /);
        refused([{ id: theirs, name: "x", data: "" }]).toThrow(/belongs to someone else/);
        refused({}).toThrow(/^entries\[0\]\.attachments: must be a list/);
        refused(Array(21).fill({ name: "x", data: "" })).toThrow(/at most 20 attachments/);
        expect(vault.load("alice").entries[0]!.attachments).toBe(1);
      });
    });
  });

  describe("sharing", () => {
    let data: ReturnType<typeof createDataExchange>;
    let work: string;
    let servers: string;
    let top: Entry;
    let deep: Entry;
    const file = (name: string, size = 3) => ({ name, data: Buffer.alloc(size, 7).toString("base64") });
    const status = (fn: () => unknown) => refusal(fn).status;

    // alice: Private › Work (shared) › Servers, with an entry in each and one at the top level.
    beforeEach(() => {
      data = createDataExchange(db, createSealer(key));
      const priv = vault.createGroup("alice", { name: "Private", parentId: null });
      work = vault.createGroup("alice", { name: "Work", parentId: priv.id }).id;
      servers = vault.createGroup("alice", { name: "Servers", parentId: work }).id;
      newEntry("alice", { title: "loose" });
      newEntry("alice", { title: "private", groupId: priv.id });
      top = newEntry("alice", { title: "top", groupId: work, totp: SECRET, attachments: { add: [file("k")] } });
      deep = newEntry("alice", { title: "deep", groupId: servers });
      vault.deleteEntry("alice", newEntry("alice", { title: "binned", groupId: work }).id);
    });

    it("shows the group with everything in it, and nothing else of the owner's", () => {
      newEntry("bob", { title: "bob's" });
      expect(vault.putShare("alice", work, "bob", "read")).toEqual([{ id: "bob", permission: "read" }]);
      const seen = vault.load("bob");
      expect(seen.groups.map((g) => [g.name, g.parentId, g.owner, g.role, g.shared])).toEqual(
        expect.arrayContaining([
          ["Work", null, "alice", "viewer", true],
          ["Servers", work, "alice", "viewer", false],
        ]),
      );
      expect(seen.groups).toHaveLength(2);
      expect(seen.entries.map((e) => [e.title, e.role]).sort()).toEqual([
        ["bob's", "owner"],
        ["deep", "viewer"],
        ["top", "viewer"],
      ]);
      expect(seen.entries.find((e) => e.title === "top")).toMatchObject({ attachments: 1, hasTotp: true });
      expect(JSON.stringify(seen)).not.toContain("hunter2");
      expect(vault.load("carol")).toEqual({ groups: [], entries: [] });
      const mine = vault.load("alice");
      expect(mine.groups.find((g) => g.id === work)).toMatchObject({ role: "owner", shared: true });
      expect(mine.groups.filter((g) => g.shared)).toHaveLength(1);
    });

    it("read only: passwords, codes and files, but no setup link and no changes", async () => {
      vault.putShare("alice", work, "bob", "read");
      expect(vault.getEntry("bob", deep.id)).toMatchObject({ password: "hunter2", role: "viewer", owner: "alice" });
      expect((await vault.totpCode("bob", top.id)).code).toMatch(/^\d{6}$/);
      expect(vault.attachment("bob", top.id, top.files[0]!.id).bytes).toHaveLength(3);
      for (const fn of [
        () => vault.totpUri("bob", top.id),
        () => vault.updateEntry("bob", top.id, { title: "x" }),
        () => vault.deleteEntry("bob", top.id),
        () => vault.purgeEntry("bob", top.id),
        () => newEntry("bob", { groupId: work }),
        () => vault.createGroup("bob", { name: "x", parentId: work }),
        () => vault.updateGroup("bob", servers, { name: "x" }),
        () => vault.deleteGroup("bob", servers),
      ]) {
        expect(status(fn)).toBe(403);
      }
      expect(vault.getEntry("alice", top.id)).toMatchObject({ title: "top", rev: top.rev });
    });

    it("read & write: adds and changes, all of it the owner's", () => {
      vault.putShare("alice", work, "bob", "write");
      const made = newEntry("bob", {
        title: "made",
        groupId: servers,
        totp: SECRET,
        attachments: { add: [file("a")] },
      });
      expect(made).toMatchObject({ owner: "alice", role: "editor" });
      expect(vault.getEntry("alice", made.id)).toMatchObject({ title: "made", role: "owner", attachments: 1 });
      expect(vault.attachment("alice", made.id, made.files[0]!.id).name).toBe("a");
      vault.updateEntry("bob", top.id, { password: "new", groupId: servers, rev: top.rev });
      expect(vault.getEntry("alice", top.id)).toMatchObject({ password: "new", groupId: servers, username: "me" });
      expect(refusal(() => vault.updateEntry("alice", top.id, { title: "x", rev: top.rev })).code).toBe("conflict");
      expect(vault.totpUri("bob", top.id)).toContain(SECRET);

      const sub = vault.createGroup("bob", { name: "Sub", parentId: work });
      expect(sub).toMatchObject({ owner: "alice", role: "editor", parentId: work, shared: false });
      expect(vault.updateGroup("bob", sub.id, { name: "Sub2", parentId: servers })).toMatchObject({ name: "Sub2" });
      vault.deleteGroup("bob", sub.id);
      expect(
        vault
          .load("alice")
          .groups.map((g) => g.name)
          .sort(),
      ).toEqual(["Private", "Servers", "Work"]);
      expect(data.exportData("bob")).toMatchObject({ entries: [], groups: [] });
    });

    it("leaves the shared group itself, its shares and removing attachments to the owner", () => {
      vault.putShare("alice", work, "bob", "write");
      vault.putShare("alice", servers, "carol", "read");
      for (const fn of [
        () => vault.updateGroup("bob", work, { name: "x" }),
        () => vault.updateGroup("bob", servers, { name: "x" }), // shared itself, with carol
        () => vault.deleteGroup("bob", servers),
        () => vault.shares("bob", work),
        () => vault.putShare("bob", work, "dave", "read"),
        () => vault.putShare("bob", servers, "dave", "read"),
        () => vault.removeShare("bob", servers, "carol"),
        () => vault.updateEntry("bob", top.id, { title: "x", attachments: { remove: [top.files[0]!.id] } }),
      ]) {
        expect(status(fn)).toBe(403);
      }
      expect(vault.getEntry("alice", top.id)).toMatchObject({ title: "top", attachments: 1 });
      expect(status(() => vault.putShare("alice", work, "alice", "read"))).toBe(400);
      expect(status(() => vault.putShare("alice", work, "dave", "admin"))).toBe(400);
      expect(status(() => vault.shares("carol", work))).toBe(404);
    });

    it("moves nothing between two people's vaults, nor out of what is shared", () => {
      vault.putShare("alice", work, "bob", "write");
      const own = vault.createGroup("bob", { name: "Bob's", parentId: null });
      const mine = newEntry("bob", { groupId: own.id });
      const priv = vault.load("alice").groups.find((g) => g.name === "Private")!.id;
      expect(status(() => vault.updateEntry("bob", top.id, { groupId: own.id }))).toBe(400);
      expect(status(() => vault.updateEntry("bob", top.id, { groupId: null }))).toBe(403);
      expect(status(() => vault.updateEntry("bob", top.id, { groupId: priv }))).toBe(400);
      expect(status(() => vault.updateEntry("bob", mine.id, { groupId: work }))).toBe(400);
      expect(status(() => vault.updateGroup("bob", own.id, { parentId: work }))).toBe(400);
      expect(status(() => vault.updateGroup("bob", servers, { parentId: null }))).toBe(403);
      expect(status(() => vault.updateGroup("bob", servers, { parentId: own.id }))).toBe(400);
      expect(status(() => vault.updateGroup("bob", servers, { parentId: servers }))).toBe(400);
      expect(vault.getEntry("bob", mine.id).groupId).toBe(own.id);
      expect(vault.getEntry("alice", top.id).groupId).toBe(work);
    });

    it("copies between two people's vaults, whole, as the group's owner's", () => {
      vault.putShare("alice", work, "bob", "write");
      const mine = newEntry("bob", {
        title: "mine",
        password: "pw",
        notes: "n",
        totp: SECRET,
        attachments: { add: [file("a"), file("b")] },
      });
      const copy = vault.copyEntry("bob", mine.id, { groupId: work });
      expect(copy).toMatchObject({ owner: "alice", role: "editor", groupId: work, hasTotp: true, attachments: 2 });
      expect(copy.id).not.toBe(mine.id);
      const seen = vault.getEntry("alice", copy.id);
      expect(seen).toMatchObject({ role: "owner", title: "mine", password: "pw", notes: "n" });
      expect(seen.files.map((f) => f.name)).toEqual(["a", "b"]);
      expect(vault.attachment("alice", copy.id, seen.files[0]!.id).bytes).toEqual(Buffer.alloc(3, 7));
      expect(vault.totpUri("alice", copy.id)).toContain(SECRET);
      // The original stays, and the two have nothing to do with each other.
      vault.updateEntry("alice", copy.id, { password: "other" });
      expect(vault.getEntry("bob", mine.id)).toMatchObject({ password: "pw", groupId: null, rev: mine.rev });
      // And out of a shared group, by someone who may change it.
      const back = vault.copyEntry("bob", top.id, { groupId: null });
      expect(back).toMatchObject({ owner: "bob", role: "owner", groupId: null, hasTotp: true, attachments: 1 });
    });

    it("a reader's copy has no TOTP; nobody copies what they can't see, or to where they may not write", () => {
      vault.putShare("alice", work, "carol", "read");
      const copy = vault.copyEntry("carol", top.id, { groupId: null });
      expect(copy).toMatchObject({ owner: "carol", hasTotp: false, attachments: 1 });
      expect(status(() => vault.totpUri("carol", copy.id))).toBe(404);
      const own = newEntry("carol", {});
      expect(status(() => vault.copyEntry("carol", own.id, { groupId: work }))).toBe(403);
      expect(status(() => vault.copyEntry("dave", top.id, { groupId: null }))).toBe(404);
      expect(status(() => vault.copyEntry("dave", newEntry("dave", {}).id, { groupId: work }))).toBe(400);
      vault.deleteEntry("alice", top.id);
      expect(status(() => vault.copyEntry("carol", top.id, { groupId: null }))).toBe(404);
      expect(status(() => vault.copyEntry("alice", top.id, { groupId: null }))).toBe(400);
    });

    it("a copy over the owner's limit for attachments leaves nothing behind", () => {
      vault.putShare("alice", work, "bob", "write");
      const big = () => ({ add: Array.from({ length: 5 }, (_, i) => file(`f${i}`, LIMITS.fileBytes)) });
      for (let i = 0; i < 3; i++) newEntry("alice", { attachments: big() });
      const mine = newEntry("bob", { attachments: big() });
      const before = vault.load("alice").entries.length;
      // alice has 15 MB and 3 bytes: 5 more is over 20.
      expect(refusal(() => vault.copyEntry("bob", mine.id, { groupId: work })).message).toMatch(/The owner's/);
      expect(vault.load("alice").entries).toHaveLength(before);
    });

    it("bins to the owner's bin, which nobody else sees; whoever could bin it can undo", () => {
      vault.putShare("alice", work, "bob", "write");
      vault.putShare("alice", work, "carol", "read");
      expect(vault.deleteEntry("bob", deep.id).deletedAt).not.toBeNull();
      expect(vault.load("alice").entries.find((e) => e.id === deep.id)!.deletedAt).not.toBeNull();
      expect(vault.load("bob").entries.some((e) => e.deletedAt || e.id === deep.id)).toBe(false);
      for (const fn of [
        () => vault.getEntry("bob", deep.id),
        () => vault.updateEntry("bob", deep.id, { title: "x" }),
        () => vault.purgeEntry("bob", deep.id),
        () => vault.restoreEntry("carol", deep.id),
      ]) {
        expect(status(fn)).toBe(404);
      }
      expect(vault.restoreEntry("bob", deep.id)).toMatchObject({ deletedAt: null, groupId: servers, role: "editor" });
      vault.deleteEntry("bob", deep.id);
      vault.deleteGroup("bob", servers);
      expect(status(() => vault.restoreEntry("bob", deep.id))).toBe(404);
      expect(vault.restoreEntry("alice", deep.id)).toMatchObject({ deletedAt: null, groupId: null });
    });

    it("takes the better permission where shares nest", () => {
      vault.putShare("alice", work, "bob", "read");
      vault.putShare("alice", servers, "bob", "write");
      expect(status(() => vault.updateEntry("bob", top.id, { title: "x" }))).toBe(403);
      expect(vault.updateEntry("bob", deep.id, { title: "x" }).role).toBe("editor");
      const roles = () => Object.fromEntries(vault.load("bob").groups.map((g) => [g.name, [g.role, g.parentId]]));
      expect(roles()).toEqual({ Work: ["viewer", null], Servers: ["editor", work] });
      vault.putShare("alice", work, "bob", "write");
      vault.putShare("alice", servers, "bob", "read");
      expect(roles()).toEqual({ Work: ["editor", null], Servers: ["editor", work] });
      vault.removeShare("alice", work, "bob");
      expect(roles()).toEqual({ Servers: ["viewer", null] });
      expect(vault.load("bob").entries).toHaveLength(1);
    });

    it("ends at once when the owner stops it, the person leaves, or the group moves out or goes", () => {
      vault.putShare("alice", work, "bob", "write");
      vault.putShare("alice", work, "carol", "read");
      vault.removeShare("alice", work, "bob");
      expect(vault.load("bob")).toEqual({ groups: [], entries: [] });
      expect(status(() => vault.getEntry("bob", top.id))).toBe(404);
      expect(status(() => vault.removeShare("alice", work, "bob"))).toBe(404);
      vault.updateGroup("alice", servers, { parentId: null });
      expect(status(() => vault.getEntry("carol", deep.id))).toBe(404);
      vault.removeShare("carol", work, "carol");
      expect(status(() => vault.getEntry("carol", top.id))).toBe(404);
      vault.putShare("alice", servers, "carol", "read");
      vault.deleteEntry("alice", deep.id);
      vault.deleteGroup("alice", servers);
      expect(db.prepare("SELECT count(*) AS n FROM group_shares").get()).toEqual({ n: 0 });
    });

    it("holds to the limits: people, and the owner's room for attachments", () => {
      for (let i = 0; i < LIMITS.sharesPerGroup; i++) vault.putShare("alice", work, `p${i}`, "write");
      expect(refusal(() => vault.putShare("alice", work, "bob", "read")).message).toMatch(/at most 50 people/);
      expect(vault.putShare("alice", work, "p0", "read")[0]).toEqual({ id: "p0", permission: "read" });
      const big = Array.from({ length: 5 }, (_, i) => file(`f${i}`, LIMITS.fileBytes - 10));
      for (let i = 0; i < 4; i++) newEntry("p1", { groupId: work, attachments: { add: big } });
      const full = refusal(() => newEntry("p1", { groupId: work, attachments: { add: [file("x", 1000)] } }));
      expect(full.message).toMatch(/^The owner's attachments/);
      newEntry("p1", { attachments: { add: [file("x", 1000)] } });
    });

    it("keeps shares through an import while the group stays, and imports nobody else's ids", () => {
      vault.putShare("alice", work, "bob", "write");
      const mine = structuredClone(data.exportData("alice"));
      mine.groups[0]!.groups[0]!.name = "Office";
      data.importData("alice", mine, false);
      expect(vault.load("bob").groups.find((g) => g.id === work)!.name).toBe("Office");
      expect(() => data.importData("bob", mine, false)).toThrow(/belongs to someone else/);
      mine.groups = [];
      data.importData("alice", mine, false);
      expect(vault.load("bob")).toEqual({ groups: [], entries: [] });
    });

    it("forgets deleted users' shares, both ways", () => {
      const bobs = vault.createGroup("bob", { name: "Bob's", parentId: null });
      vault.putShare("alice", work, "bob", "write");
      vault.putShare("alice", work, "carol", "read");
      vault.putShare("bob", bobs.id, "alice", "read");
      vault.forgetOwners(["bob"], 1);
      expect(vault.shares("alice", work)).toEqual([{ id: "carol", permission: "read" }]);
      expect(vault.load("alice").groups.some((g) => g.role !== "owner")).toBe(false);
      expect(db.prepare("SELECT count(*) AS n FROM group_shares").get()).toEqual({ n: 1 });
    });

    it("comes to a database from before sharing, keeping what is in it", () => {
      const path = join(mkdtempSync(join(tmpdir(), "janus-")), "janus.db");
      try {
        let old = openDatabase(path);
        const before = createVault(old, createSealer(key));
        const g = before.createGroup("alice", { name: "Old", parentId: null });
        const e = before.createEntry("alice", { groupId: g.id, title: "Old", attachments: { add: [file("a")] } });
        old.exec("DROP TABLE group_shares; DROP INDEX groups_parent; PRAGMA user_version = 2");
        old.close();
        old = openDatabase(path);
        const again = createVault(old, createSealer(key));
        expect(again.getEntry("alice", e.id)).toMatchObject({ title: "Old", attachments: 1, role: "owner" });
        again.putShare("alice", g.id, "bob", "read");
        expect(again.getEntry("bob", e.id).title).toBe("Old");
        old.close();
      } finally {
        rmSync(dirname(path), { recursive: true });
      }
    });
  });

  describe("forgetOwners", () => {
    it("deletes the whole vault of users deleted from Heimdall, and nobody else's", () => {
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
        attachments: { added: 0, changed: 0, deleted: 0, unchanged: 0 },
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
        attachments: { added: 0, changed: 0, deleted: 0, unchanged: 0 },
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
