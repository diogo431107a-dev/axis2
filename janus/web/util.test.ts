import { describe, expect, it } from "vitest";
import type { Group } from "../shared/protocol.ts";
import { groupChoices, ownersOf, sharedByMe, who } from "./util.ts";

const group = (id: string, parentId: string | null, more: Partial<Group> = {}): Group => ({
  id,
  parentId,
  name: id.toUpperCase(),
  owner: "me",
  role: "owner",
  shared: false,
  createdAt: "",
  updatedAt: "",
  ...more,
});
const ana = { username: "ana", name: "Ana" };
const groups = [
  group("a", null, { shared: true }),
  group("b", "a"),
  group("c", "b"),
  group("d", null),
  group("w", null, { owner: "1", role: "editor", shared: true, ownerPerson: ana }),
  group("x", "w", { owner: "1", role: "editor" }), // just made here: without its owner's name
  group("r", null, { owner: "2", role: "viewer", shared: true, ownerPerson: null }),
];

describe("sharing on the page", () => {
  it("names people", () => {
    expect([who(ana), who({ username: "bo", name: "bo" }), who(null)]).toEqual(["Ana (ana)", "bo", "someone"]);
    expect(ownersOf(groups)).toEqual(
      new Map([
        ["1", ana],
        ["2", null],
      ]),
    );
  });
  it("knows which own groups others see", () => {
    expect([...sharedByMe(groups)].sort()).toEqual(["a", "b", "c"]);
  });
  it("offers only groups something may go in", () => {
    const labels = (owner: string | null) => groupChoices(groups, owner).map((g) => g.label);
    const mine = ["A · shared", "A › B · shared", "A › B › C · shared", "D"];
    expect(labels("me")).toEqual(mine);
    expect(labels("1")).toEqual(["W · shared by Ana (ana)", "W › X · shared by Ana (ana)"]);
    expect(labels(null)).toEqual([...mine, ...labels("1")]);
  });
});
