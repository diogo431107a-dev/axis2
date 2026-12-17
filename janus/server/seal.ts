import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { KEY_BYTES } from "./keys.ts";

// Encryption of what is stored: each value is JSON, or the bytes of a file, sealed with AES-256-GCM.
//
//   [version: 1 byte = 1][IV: 12 bytes][ciphertext][tag: 16 bytes]
//
// Every value is sealed for a context ("entries.data:<owner>:<id>") that is authenticated with it
// (GCM's additional data) but not stored: a value copied to another row, or another user's row,
// fails to open instead of showing up there.

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** How much longer a sealed value is than what is in it. */
export const SEAL_OVERHEAD = 1 + IV_BYTES + TAG_BYTES;

/** A sealed value didn't open: wrong key, wrong context, or damaged. */
export class OpenError extends Error {}

export interface Sealer {
  seal(value: unknown, context: string): Uint8Array;
  open<T>(blob: Uint8Array, context: string): T;
  /** The same for bytes (a file), which come back exactly as they went in. */
  sealBytes(bytes: Uint8Array, context: string): Uint8Array;
  openBytes(blob: Uint8Array, context: string): Buffer;
}

export function createSealer(key: Buffer): Sealer {
  if (key.length !== KEY_BYTES) throw new Error(`The key must be ${KEY_BYTES} bytes`);
  const aad = (context: string) => Buffer.from(`janus:v${VERSION}:${context}`, "utf8");

  const sealer: Sealer = {
    seal: (value, context) => sealer.sealBytes(Buffer.from(JSON.stringify(value), "utf8"), context),
    open: <T>(blob: Uint8Array, context: string) => JSON.parse(sealer.openBytes(blob, context).toString("utf8")) as T,

    sealBytes(bytes, context) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
      cipher.setAAD(aad(context));
      const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
      return Buffer.concat([Buffer.of(VERSION), iv, body, cipher.getAuthTag()]);
    },

    openBytes(blob, context) {
      const data = Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength);
      if (data.length < SEAL_OVERHEAD || data[0] !== VERSION) {
        throw new OpenError(`Not a sealed value (${context})`);
      }
      const iv = data.subarray(1, 1 + IV_BYTES);
      const tag = data.subarray(data.length - TAG_BYTES);
      const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
      decipher.setAAD(aad(context));
      decipher.setAuthTag(tag);
      try {
        return Buffer.concat([decipher.update(data.subarray(1 + IV_BYTES, data.length - TAG_BYTES)), decipher.final()]);
      } catch {
        throw new OpenError(`Could not decrypt ${context}: wrong key, or the data was changed`);
      }
    },
  };
  return sealer;
}
