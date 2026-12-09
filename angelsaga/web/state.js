// The game in play: one object for the whole page, the saved game plus its `ui`. net.js sets it
// when a game is loaded or started; the screens, the battle and the input read and change it.
// The rules never use it: they take the game as an argument.

export let state;
export function setState(s) {
  state = s;
}
