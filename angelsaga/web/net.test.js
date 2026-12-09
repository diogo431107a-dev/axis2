import { afterEach, describe, expect, it, vi } from "vitest";

// The screens aren't needed here; starting only asks for a redraw.
vi.mock("./views.js", () => ({ render: () => {} }));
const { account, boot } = await import("./net.js");
// The namespace, not a copy: net.js replaces the state object.
const game = await import("./state.js");

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("starting", () => {
  it("sends a browser without a Heimdall 2 session to Heimdall 2's sign-in, to come back here", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(401, { error: "Not signed in", loginUrl: "https://heimdall2.example" })),
    );
    const replace = vi.spyOn(location, "replace").mockImplementation(() => {});
    await boot();
    const to = new URL(replace.mock.calls[0][0]);
    expect(to.origin).toBe("https://heimdall2.example");
    expect(to.searchParams.get("next")).toBe(location.href);
  });

  it("asks a signed-in player without a hero to make one", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(200, {
          id: "u-7",
          username: "prefsbs",
          name: "Prefs",
          tier: "1",
          tierLabel: "Tier 1",
          accountUrl: "https://heimdall2.example",
          hero: null,
        }),
      ),
    );
    await boot();
    expect(account.player).toBe(null);
    expect(account.me).toEqual({
      name: "Prefs",
      username: "prefsbs",
      tierLabel: "Tier 1",
      accountUrl: "https://heimdall2.example",
    });
    expect(game.state.ui.view).toBe("welcome");
  });
});
