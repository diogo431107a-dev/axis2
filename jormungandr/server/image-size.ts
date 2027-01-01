// The width and height of a picture, read from the start of its file, so the server can check an
// uploaded picture's proportions without decoding it. Whether it can be displayed at all is for the
// admin's browser to say: the studio page shows the picture to itself before sending it.
import { wrongShape } from "../shared/studio.ts";
import { MAX_ART_BYTES, StoreError, sniffImage } from "./store.ts";

export interface ImageSize {
  width: number;
  height: number;
}

/** The size a JPEG, PNG or WebP is shown at, or null when the file doesn't say. */
export function imageSize(bytes: Uint8Array): ImageSize | null {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    const ext = sniffImage(b)?.ext;
    const size = ext === "png" ? pngSize(b) : ext === "jpg" ? jpegSize(b) : ext === "webp" ? webpSize(b) : null;
    return size && size.width > 0 && size.height > 0 ? size : null;
  } catch (err) {
    if (err instanceof RangeError) return null; // the file ends too early
    throw err;
  }
}

/** Refuses an uploaded picture a card can't have, saying why. Returns its type and file ending. */
export function checkUpload(bytes: Uint8Array): { type: string; ext: string } {
  if (bytes.length > MAX_ART_BYTES) throw new StoreError(413, "The picture is larger than 20 MB");
  const kind = sniffImage(bytes.subarray(0, 16));
  if (!kind) throw new StoreError(415, "That isn't a JPEG, PNG or WebP picture");
  const size = imageSize(bytes);
  if (!size) throw new StoreError(415, "The picture is damaged: it doesn't say how large it is");
  const wrong = wrongShape(size.width, size.height);
  if (wrong) throw new StoreError(400, wrong);
  return kind;
}

const pngSize = (b: Buffer): ImageSize => ({ width: b.readUInt32BE(16), height: b.readUInt32BE(20) });

function webpSize(b: Buffer): ImageSize | null {
  switch (b.toString("latin1", 12, 16)) {
    case "VP8 ":
      return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    case "VP8L": {
      const bits = b.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case "VP8X":
      return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
    default:
      return null;
  }
}

function jpegSize(b: Buffer): ImageSize | null {
  let turned = false;
  for (let at = 2; ;) {
    if (b.readUInt8(at) !== 0xff) return null;
    const marker = b.readUInt8(at + 1);
    if (marker === 0xff) {
      at++; // padding
      continue;
    }
    const length = b.readUInt16BE(at + 2);
    // The frame headers: every SOF marker, leaving out DHT (c4), JPG (c8) and DAC (cc).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = b.readUInt16BE(at + 5);
      const width = b.readUInt16BE(at + 7);
      return turned ? { width: height, height: width } : { width, height };
    }
    if (marker === 0xda || marker === 0xd9 || length < 2) return null; // the picture began, or ended
    if (marker === 0xe1 && b.toString("latin1", at + 4, at + 10) === "Exif\0\0") {
      turned = onItsSide(b.subarray(at + 10, at + 2 + length));
    }
    at += 2 + length;
  }
}

/** Whether a photo's Exif data says it is stored on its side (orientations 5 to 8), as phones do. */
function onItsSide(tiff: Buffer): boolean {
  try {
    const little = tiff.toString("latin1", 0, 2) === "II";
    const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
    const dir = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
    for (let i = 0; i < u16(dir); i++) {
      const entry = dir + 2 + i * 12;
      if (u16(entry) === 0x0112) return u16(entry + 8) >= 5 && u16(entry + 8) <= 8;
    }
  } catch (err) {
    if (!(err instanceof RangeError)) throw err; // broken Exif data: browsers ignore it too
  }
  return false;
}
