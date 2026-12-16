import { describe, expect, it } from "vitest";
import { chatHtml, fileNameFor, paragraphsOf, personaName, type ExportTurn } from "./exportChat.ts";

// Local noon, so the day is the same in any time zone the tests run in.
const at = (date: string) => new Date(`${date}T12:00:00`).toISOString();

describe("personaName", () => {
  it("reads a Name line in the user persona", () => {
    expect(personaName("<char>Luvia</char>\n<user_persona>\nName: Diro\nAge: 34\n</user_persona>")).toBe("Diro");
    expect(personaName("<USER_PERSONA>**Name:** Diro Valen, a scholar</USER_PERSONA>")).toBe("Diro Valen");
    expect(personaName("<user_persona>\n- name — Diro.\n</user_persona>")).toBe("Diro");
  });

  it("reads 'named', 'called' or 'name is'", () => {
    expect(personaName("<user_persona>The user is a scholar named Diro, who summoned her.</user_persona>")).toBe(
      "Diro",
    );
    expect(personaName("<user_persona>You are her master, called Lord Ash.</user_persona>")).toBe("Lord Ash");
    expect(personaName("<user_persona>His name is Diro.</user_persona>")).toBe("Diro");
  });

  it("takes a short first line as the name", () => {
    expect(personaName("<user_persona>\nDiro\nA tired scholar of the occult.\n</user_persona>")).toBe("Diro");
  });

  it("gives null when there is no persona or no name in it", () => {
    expect(personaName("Name: Luvia")).toBeNull();
    expect(personaName("<user_persona>\nA tired scholar of the occult, alone in a manor.\n</user_persona>")).toBeNull();
  });

  it("looks only inside the persona", () => {
    expect(personaName("Name: Luvia\n<user_persona>\nName: Diro\n</user_persona>")).toBe("Diro");
  });
});

describe("fileNameFor", () => {
  it("keeps the title, without characters Windows refuses", () => {
    expect(fileNameFor("Luvia - demon maid")).toBe("Luvia - demon maid.html");
    expect(fileNameFor('Tea? "Black" / green: <now>')).toBe("Tea Black green now.html");
    expect(fileNameFor(" ... ")).toBe("Chat.html");
  });
});

describe("paragraphsOf", () => {
  it("sets actions in italics without their asterisks", () => {
    expect(paragraphsOf("*She curtsies.* Master...\n\nYou called?")).toBe(
      "<p><em>She curtsies.</em> Master...</p><p>You called?</p>",
    );
  });

  it("escapes what it is given", () => {
    expect(paragraphsOf("<script>alert('x')</script> & *<b>*")).toBe(
      "<p>&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; &amp; <em>&lt;b&gt;</em></p>",
    );
  });

  it("keeps single line breaks and drops empty paragraphs", () => {
    expect(paragraphsOf("one\ntwo\n\n\n\nthree\n")).toBe("<p>one<br>two</p><p>three</p>");
  });

  it("ends an unclosed action with its paragraph", () => {
    expect(paragraphsOf("*She waits\n\nWell?")).toBe("<p><em>She waits</em></p><p>Well?</p>");
  });
});

describe("chatHtml", () => {
  const turns: ExportTurn[] = [
    { speaker: "Luvia", mine: false, text: "*Bows.* Master.", at: at("2026-11-14"), pictures: [] },
    {
      speaker: "Diro",
      mine: true,
      text: "Tea, please.",
      at: at("2026-11-14"),
      pictures: [{ src: "data:image/jpeg;base64,AAAA", caption: "Luvia with the tray" }],
    },
    { speaker: "Luvia", mine: false, text: "At once.", at: at("2026-11-16"), pictures: [] },
  ];
  const html = chatHtml({
    companionName: "Luvia",
    chatTitle: "Luvia & the manor",
    turns,
    portrait: "data:image/jpeg;base64,BBBB",
    exportedAt: at("2026-12-16"),
  });

  it("is one page with its title, portrait and span of days", () => {
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html).toContain("<title>Luvia &amp; the manor · Luvia</title>");
    expect(html).toContain('<img class=portrait src="data:image/jpeg;base64,BBBB" alt="">');
    expect(html).toContain("<h1>Luvia</h1>");
    expect(html).toContain("<div class=meta>Luvia &amp; the manor<br>2026-11-14 to 2026-11-16</div>");
    expect(html).toContain('<a href="#d20261114">2026-11-14</a> · <a href="#d20261116">2026-11-16</a>');
    expect(html).toContain("Exported from Valhalla 2026-12-16 12:00");
  });

  it("gives each day one heading, the ISO way", () => {
    expect(html.match(/<h2 /g)).toHaveLength(2);
    expect(html).toContain("<h2 id=d20261114>2026-11-14 W46-6 Sat</h2>");
    expect(html).toContain("<h2 id=d20261116>2026-11-16 W47-1 Mon</h2>");
  });

  it("marks your turns and puts each picture after its message", () => {
    expect(html).toContain(
      '<div class="turn you"><div class=who>Diro</div><p>Tea, please.</p></div>' +
        '<div class=plates><figure><img src="data:image/jpeg;base64,AAAA" alt="Luvia with the tray">' +
        "<figcaption>Luvia with the tray</figcaption></figure></div>",
    );
    expect(html).toContain('<div class="turn"><div class=who>Luvia</div><p><em>Bows.</em> Master.</p></div>');
  });

  it("leaves the portrait and day links out when there are none", () => {
    const plain = chatHtml({
      companionName: "Luvia",
      chatTitle: "One day",
      turns: [turns[0]!],
      portrait: null,
      exportedAt: at("2026-12-16"),
    });
    expect(plain).not.toContain("class=portrait");
    expect(plain).not.toContain("<nav>");
    expect(plain).toContain("<div class=meta>One day<br>2026-11-14</div>");
  });
});
