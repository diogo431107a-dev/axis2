import "@fontsource/press-start-2p/400.css";
import "@fontsource/pixelify-sans/400.css";
import "@fontsource/pixelify-sans/600.css";
import "./style.css";
import "./input.js";
import { boot } from "./net.js";
import { loadArt } from "./sprites.js";

/* =====================================================================
   BOOT
   ===================================================================== */
if (document.fonts && document.fonts.load) document.fonts.load('9px "Press Start 2P"').catch(() => {});
// The companions' art first, so no screen draws the old figures and then swaps them.
loadArt().then(boot);
