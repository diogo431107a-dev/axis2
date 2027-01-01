// Where the page starts: Heimdall's sign-in if nobody is signed in, then the game. The game
// (game.js, the pilot's script as it was) loads only once Heimdall says the plan includes Valgrind.
import { SignedOutError, fetchMe, goToSignIn } from "@axis2/heimdall-client/browser";

const boot = document.querySelector<HTMLElement>("#boot")!;
const start = document.querySelector<HTMLElement>("#bStart")!;

/** When Valgrind can't be reached or can't load: the reason, and a button to try again. */
function trouble(message: string) {
  boot.textContent = message;
  const again = document.createElement("button");
  again.className = "btn";
  again.textContent = "Try again";
  again.addEventListener("click", () => location.reload());
  boot.append(document.createElement("br"), again);
}

async function main() {
  try {
    await fetchMe();
  } catch (err) {
    if (err instanceof SignedOutError) return goToSignIn(err);
    return trouble("Valgrind can't be reached. It starts when it is opened, so try again in a moment.");
  }
  document.body.classList.remove("opening");
  try {
    await import("./game.js");
  } catch (err) {
    console.error(err);
    return trouble("The game couldn't load. Try again in a moment.");
  }
  boot.hidden = true;
  start.hidden = false;
}

void main();
