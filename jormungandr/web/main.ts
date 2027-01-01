// Where the page starts: Heimdall's sign-in if nobody is signed in, then the cards and the
// player's game, then the game itself.
import "@fontsource/cinzel/600.css";
import "@fontsource/cinzel/800.css";
import "@fontsource/alegreya-sans/400.css";
import "@fontsource/alegreya-sans/400-italic.css";
import "@fontsource/alegreya-sans/500.css";
import "@fontsource/alegreya-sans/700.css";
import "./style.css";
import { cleanGame } from "../shared/save.ts";
import { DEF, esc, setCards } from "./cards.ts";
import { render, setSaveStatus, start, game } from "./game.ts";
import { fillIcons } from "./icons.ts";
import { api, keepSaved, loadCards, loadGame, takeNotice, type Me } from "./net.ts";

/** When Jörmungandr can't be reached or can't load: the reason, and a button to try again. */
function trouble(message: string) {
  document.querySelector("#view")!.innerHTML =
    `<h1>Jörmungandr</h1><p class="err">${esc(message)}</p><p class="muted">Jörmungandr starts when it is opened; if it was resting, the first try can take a few seconds.</p><div class="brow"><button class="btn pri" id="retry">Try again</button></div>`;
  document.querySelector("#retry")!.addEventListener("click", () => location.reload());
}

async function boot() {
  fillIcons();
  const who = await api<Me>("GET", "/me");
  if (who.status === 401) return; // gone to Heimdall's sign-in page
  if (who.status !== 200) return trouble(who.data.error ?? "Jörmungandr can't be reached. Try again in a moment.");
  const cards = await loadCards();
  if (!cards) return trouble("Couldn't load the cards. Try again in a moment.");
  setCards(cards.cards);
  const saved = await loadGame();
  if (saved.error) return trouble(saved.error);
  start(who.data, saved.game && cleanGame(saved.game, (id) => DEF.has(id)), takeNotice(), async () => {
    const fresh = await loadCards();
    if (fresh) setCards(fresh.cards);
  });
  keepSaved(game, setSaveStatus);
  document.querySelector<HTMLElement>(".top")!.hidden = false;
  render();
}

void boot();
