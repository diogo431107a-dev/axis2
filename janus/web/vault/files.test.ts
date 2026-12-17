import { describe, expect, it } from "vitest";
import { LIMITS, type EntryFile } from "../../shared/protocol.ts";
import { createBody, isDirty, newDraft, patchBody, type Draft } from "./draft.ts";
import { cleanName, pastedKey, readFile, toBase64, whyNot } from "./files.ts";

const saved = (id: string, size = 10): EntryFile => ({ id, name: id, size, createdAt: "", ssh: null });
const draft = (changes: Partial<Draft> = {}): Draft => ({ ...newDraft(null), ...changes });

describe("files to attach", () => {
  it("turns any bytes into base64, big files too", () => {
    const bytes = Uint8Array.from({ length: 70_001 }, (_, i) => i % 256);
    expect(toBase64(bytes)).toBe(btoa(String.fromCharCode(...bytes)));
    expect(toBase64(new Uint8Array())).toBe("");
  });

  it("reads a chosen file unchanged", async () => {
    const bytes = Uint8Array.of(0, 13, 10, 255, 32);
    const file = await readFile(new File([bytes], "id.der"));
    expect(file).toMatchObject({ name: "id.der", size: 5, data: btoa(String.fromCharCode(...bytes)) });
  });

  it("gives a pasted key Unix line endings and exactly one at the end", () => {
    for (const text of ["\n-----BEGIN-----\r\nAAAA\r\n-----END-----", "-----BEGIN-----\nAAAA\n-----END-----\n\n "]) {
      const { data } = pastedKey("id", text);
      expect(atob(data)).toBe("-----BEGIN-----\nAAAA\n-----END-----\n");
    }
  });

  it("makes a name Janus takes", () => {
    expect(cleanName(" C:\\keys/id\n")).toBe("C:_keys_id_");
    expect(cleanName("  ")).toBe("file");
    expect(cleanName("x".repeat(300))).toHaveLength(255);
  });

  it("says why files don't fit, without counting the ones being removed", () => {
    expect(whyNot(draft(), [{ name: "big", size: LIMITS.fileBytes + 1 }])).toMatch(/bigger than 1 MB/);
    const full = draft({ files: Array.from({ length: 20 }, (_, i) => saved(`f${i}`)) });
    expect(whyNot(full, [{ name: "x", size: 1 }])).toMatch(/at most 20/);
    expect(whyNot({ ...full, removeFiles: ["f3"] }, [{ name: "x", size: 1 }])).toBeNull();
    const heavy = draft({ files: Array.from({ length: 5 }, (_, i) => saved(`f${i}`, LIMITS.fileBytes)) });
    expect(whyNot(heavy, [{ name: "x", size: 1 }])).toMatch(/5 MB together/);
  });

  it("are sent when saving, and only then make the draft dirty", () => {
    const d = draft({ id: "e", rev: 3, files: [saved("old")] });
    expect(isDirty(d)).toBe(false);
    expect(patchBody(d)).toEqual({ rev: 3 });
    const changed = { ...d, addFiles: [{ key: "k", name: "a", size: 1, data: "AA==" }], removeFiles: ["old"] };
    expect(isDirty(changed)).toBe(true);
    expect(patchBody(changed)).toEqual({
      rev: 3,
      attachments: { add: [{ name: "a", data: "AA==" }], remove: ["old"] },
    });
    expect(createBody(draft())).not.toHaveProperty("attachments");
  });
});
