import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UploadedFile } from "../../shared/protocol.ts";
import { UploadError } from "../files/upload.ts";
import { Outliner } from "../model/outliner.ts";
import { importCherryTree, importFile } from "./importer.ts";

const upload = vi.hoisted(() => vi.fn<(o: unknown, id: string, file: File) => Promise<UploadedFile>>());
vi.mock("../files/upload.ts", async (original) => ({ ...(await original<object>()), uploadOne: upload }));

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const notices: string[] = [];
let o: Outliner;

beforeEach(() => {
  localStorage.clear();
  notices.length = 0;
  // Nothing is sent: these tests are about what the page does.
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  o = new Outliner("me", { notice: (m) => notices.push(m) });
  vi.spyOn(o.sync, "whenSaved").mockResolvedValue();
  let n = 0;
  upload.mockReset().mockImplementation(async (_o, _id, file) => {
    const image = file.name.endsWith(".png");
    return { id: uuid(++n), name: file.name, type: image ? "image/png" : "application/pdf", size: file.size };
  });
});
afterEach(() => {
  o.sync.stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const DOC = `<cherrytree><node unique_id="1" name="N" prog_lang="custom-colors"><rich_text>a  b
end</rich_text>
<encoded_png char_offset="2">UE5H</encoded_png>
<encoded_png char_offset="6" filename="r.pdf">UERG</encoded_png></node>
<node unique_id="2" master_id="1"/></cherrytree>`;
const file = () => new File([DOC], "notes.ctd");

/** The outline as indented lines. */
function shown(): string[] {
  const source = o.textSource();
  const lines: string[] = [];
  const walk = (id: string, pad: string) => {
    lines.push(pad + source.get(id)!.content);
    source.children(id).forEach((kid) => walk(kid, `${pad} `));
  };
  source.children(null).forEach((id) => walk(id, ""));
  return lines;
}
const page = (image: string, pdf: string) => [" N", `  a ${image} b`, `  ${pdf}end`];

describe("importCherryTree", () => {
  it("shows the bullets at once, then each image and file in place of its name", async () => {
    const { uploads } = await importCherryTree(o, file());
    expect(shown()[0]).toMatch(/^Imported notes\.ctd \d{4}-\d{2}-\d{2}$/);
    const names = page("[image-1.png]", "[r.pdf]");
    expect(shown().slice(1)).toEqual([...names, ...names]);
    await uploads;
    const done = page(`![image-1.png](/api/files/${uuid(1)})`, `[r.pdf](/api/files/${uuid(2)})`);
    // The shared node's copy shows the same files, uploaded once.
    expect(shown().slice(1)).toEqual([...done, ...done]);
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls.map(([, , f]) => [f.name, f.type, f.size])).toEqual([
      ["image-1.png", "image/png", 3],
      ["r.pdf", "", 3],
    ]);
    expect(notices).toEqual([]);

    o.undo();
    expect(shown()).toEqual([]);
    o.redo();
    expect(shown().slice(1)).toEqual([...done, ...done]);
  });

  it("keeps the name of a file that fails, and goes on with the next", async () => {
    upload.mockRejectedValueOnce(new UploadError(413, "too large"));
    await (
      await importCherryTree(o, file())
    ).uploads;
    expect(shown().slice(1, 4)).toEqual(page("[image-1.png]", `[r.pdf](/api/files/${uuid(1)})`));
    expect(notices).toEqual([
      "1 of the document’s 2 images and files couldn’t be uploaded (too large). Their names are in the text.",
    ]);
  });

  it("stops when the server takes no more", async () => {
    upload.mockRejectedValueOnce(new UploadError(507, "the disk is full"));
    await (
      await importCherryTree(o, file())
    ).uploads;
    expect(upload).toHaveBeenCalledTimes(1);
    expect(notices[0]).toMatch(/^2 of the document’s 2 images and files .*disk is full/);
  });

  it("stops when the import is undone meanwhile", async () => {
    upload.mockImplementationOnce(async (_o, _id, f) => {
      o.undo();
      return { id: uuid(9), name: f.name, type: "image/png", size: 3 };
    });
    await (
      await importCherryTree(o, file())
    ).uploads;
    expect(upload).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual([]);
    expect(notices).toEqual([]);
  });

  it("says so when the bullets can't be saved", async () => {
    vi.mocked(o.sync.whenSaved).mockRejectedValue(new Error("The server can't be reached"));
    await (
      await importCherryTree(o, file())
    ).uploads;
    expect(upload).not.toHaveBeenCalled();
    expect(notices[0]).toMatch(/^2 images and files .*can't be reached/);
  });
});

describe("importFile", () => {
  it("tells the two formats apart by name, and says why one can't be read", async () => {
    await importFile(o, new File(['<opml><body><outline text="x"/></body></opml>'], "a.opml"));
    expect(shown()[1]).toBe(" x");
    await importFile(o, new File(["nothing"], "b.ctd"));
    expect(notices).toEqual(["b.ctd: This isn’t a CherryTree document."]);
  });
});
