// The icons the game uses: Tabler's outline icons, the same set the game was designed with,
// bundled one by one instead of the whole icon font.

import arrowBigUpLines from "@tabler/icons/outline/arrow-big-up-lines.svg?raw";
import arrowLeft from "@tabler/icons/outline/arrow-left.svg?raw";
import arrowRight from "@tabler/icons/outline/arrow-right.svg?raw";
import book from "@tabler/icons/outline/book.svg?raw";
import buildingStore from "@tabler/icons/outline/building-store.svg?raw";
import cards from "@tabler/icons/outline/cards.svg?raw";
import coin from "@tabler/icons/outline/coin.svg?raw";
import diamond from "@tabler/icons/outline/diamond.svg?raw";
import home from "@tabler/icons/outline/home.svg?raw";
import layoutGrid from "@tabler/icons/outline/layout-grid.svg?raw";
import playerPause from "@tabler/icons/outline/player-pause.svg?raw";
import playerPlay from "@tabler/icons/outline/player-play.svg?raw";
import plus from "@tabler/icons/outline/plus.svg?raw";
import refresh from "@tabler/icons/outline/refresh.svg?raw";
import sparkles from "@tabler/icons/outline/sparkles.svg?raw";
import star from "@tabler/icons/outline/star.svg?raw";
import sword from "@tabler/icons/outline/sword.svg?raw";
import swords from "@tabler/icons/outline/swords.svg?raw";
import usersGroup from "@tabler/icons/outline/users-group.svg?raw";
import x from "@tabler/icons/outline/x.svg?raw";
import zoomIn from "@tabler/icons/outline/zoom-in.svg?raw";
import database from "@tabler/icons/outline/database.svg?raw";
import download from "@tabler/icons/outline/download.svg?raw";
import upload from "@tabler/icons/outline/upload.svg?raw";
import photo from "@tabler/icons/outline/photo.svg?raw";
import trash from "@tabler/icons/outline/trash.svg?raw";
import user from "@tabler/icons/outline/user.svg?raw";
// The card studio's.
import brush from "@tabler/icons/outline/brush.svg?raw";
import check from "@tabler/icons/outline/check.svg?raw";
import deviceFloppy from "@tabler/icons/outline/device-floppy.svg?raw";
import eyeOff from "@tabler/icons/outline/eye-off.svg?raw";
import fileExport from "@tabler/icons/outline/file-export.svg?raw";
import fileImport from "@tabler/icons/outline/file-import.svg?raw";
import loader2 from "@tabler/icons/outline/loader-2.svg?raw";
import search from "@tabler/icons/outline/search.svg?raw";
import settings from "@tabler/icons/outline/settings.svg?raw";
import wand from "@tabler/icons/outline/wand.svg?raw";

const SVG: Record<string, string> = {
  "arrow-big-up-lines": arrowBigUpLines,
  "arrow-left": arrowLeft,
  "arrow-right": arrowRight,
  book: book,
  "building-store": buildingStore,
  cards: cards,
  coin: coin,
  diamond: diamond,
  home: home,
  "layout-grid": layoutGrid,
  "player-pause": playerPause,
  "player-play": playerPlay,
  plus: plus,
  refresh: refresh,
  sparkles: sparkles,
  star: star,
  sword: sword,
  swords: swords,
  "users-group": usersGroup,
  x: x,
  "zoom-in": zoomIn,
  database: database,
  download: download,
  upload: upload,
  photo: photo,
  trash: trash,
  user: user,
  brush: brush,
  check: check,
  "device-floppy": deviceFloppy,
  "eye-off": eyeOff,
  "file-export": fileExport,
  "file-import": fileImport,
  "loader-2": loader2,
  search: search,
  settings: settings,
  wand: wand,
};

export type IconName = keyof typeof SVG;

/** An icon as markup: an inline SVG that takes the text's colour and size. Hidden from screen readers. */
export function icon(name: string, extra = ""): string {
  const svg = SVG[name];
  if (!svg) throw new Error(`No icon ${name}`);
  return svg
    .replace("<svg", `<svg aria-hidden="true" focusable="false"${extra ? ` style="${extra}"` : ""}`)
    .replace(/class="[^"]*"/, 'class="ti"');
}

/** Fills every <i data-icon="…"> in `root` with its icon (the page's fixed markup uses these). */
export function fillIcons(root: ParentNode = document): void {
  for (const el of root.querySelectorAll<HTMLElement>("i[data-icon]")) el.outerHTML = icon(el.dataset.icon!);
}
