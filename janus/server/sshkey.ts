// Recognises SSH keys among attached files, and reads what can be told without a passphrase: the
// type, the fingerprint and the public key. Formats:
//
//   OpenSSH private keys   the public key is outside the encrypted part, so it always shows
//   PuTTY's .ppk (2, 3)    the same
//   PEM (PKCS#1, PKCS#8, SEC1)   read by Node; with a passphrase, only that it has one
//   DER, the same in binary      without a passphrase only
//   public keys            one line, "ssh-ed25519 AAAA… comment"
//
// Anything else, or anything damaged, is simply not a key: null, never an error.
import { createHash, createPrivateKey, createPublicKey, type KeyObject } from "node:crypto";
import type { SshKeyInfo } from "../shared/protocol.ts";

/** Key types by their SSH names, with how many fields an OpenSSH private key has before its comment. */
const TYPES: Record<string, { name: string; privateFields?: number }> = {
  "ssh-ed25519": { name: "ED25519", privateFields: 2 },
  "ssh-rsa": { name: "RSA", privateFields: 6 },
  "ssh-dss": { name: "DSA", privateFields: 5 },
  "ecdsa-sha2-nistp256": { name: "ECDSA 256", privateFields: 3 },
  "ecdsa-sha2-nistp384": { name: "ECDSA 384", privateFields: 3 },
  "ecdsa-sha2-nistp521": { name: "ECDSA 521", privateFields: 3 },
  "sk-ssh-ed25519@openssh.com": { name: "ED25519-SK" },
  "sk-ecdsa-sha2-nistp256@openssh.com": { name: "ECDSA-SK" },
};

/** Reads SSH's wire format: numbers of 4 bytes, and strings after their length. Throws past the end. */
class Reader {
  readonly #data: Buffer;
  #at = 0;
  constructor(data: Buffer) {
    this.#data = data;
  }
  uint32(): number {
    const n = this.#data.readUInt32BE(this.#at);
    this.#at += 4;
    return n;
  }
  bytes(): Buffer {
    const length = this.uint32();
    if (length > this.#data.length - this.#at) throw new RangeError("Past the end");
    this.#at += length;
    return this.#data.subarray(this.#at - length, this.#at);
  }
  text(): string {
    return this.bytes().toString("utf8");
  }
}

const wire = (...parts: (string | Buffer)[]) =>
  Buffer.concat(
    parts.flatMap((part) => {
      const bytes = typeof part === "string" ? Buffer.from(part, "utf8") : part;
      const length = Buffer.alloc(4);
      length.writeUInt32BE(bytes.length);
      return [length, bytes];
    }),
  );

/** A comment as one line of plain text. */
const oneLine = (comment: string) => comment.replace(/[\p{Cc}\s]+/gu, " ").trim();

/** What a public key in SSH's wire format says; null if its type is unknown. */
function describe(blob: Buffer, comment = ""): Pick<SshKeyInfo, "type" | "fingerprint" | "publicKey"> | null {
  const reader = new Reader(blob);
  const algorithm = reader.text();
  if (!Object.hasOwn(TYPES, algorithm)) return null;
  let type = TYPES[algorithm]!.name;
  const first = reader.bytes(); // every type has at least one field
  if (algorithm === "ssh-rsa") {
    const modulus = reader.bytes().toString("hex").replace(/^0+/, "");
    if (!modulus) return null;
    type = `RSA ${modulus.length * 4 - (Math.clz32(parseInt(modulus[0]!, 16)) - 28)}`;
  } else if (first.length === 0) return null;
  return {
    type,
    fingerprint: `SHA256:${createHash("sha256").update(blob).digest("base64").replace(/=+$/, "")}`,
    publicKey: [algorithm, blob.toString("base64"), oneLine(comment)].filter(Boolean).join(" "),
  };
}

function readOpenSsh(text: string): SshKeyInfo | null {
  const body = /^-----BEGIN OPENSSH PRIVATE KEY-----([\s\S]+?)-----END OPENSSH PRIVATE KEY-----$/.exec(text)?.[1];
  if (body === undefined) return null;
  const data = Buffer.from(body, "base64");
  const magic = "openssh-key-v1\0";
  if (data.subarray(0, magic.length).toString("latin1") !== magic) return null;
  const reader = new Reader(data.subarray(magic.length));
  const encrypted = reader.text() !== "none"; // the cipher
  reader.bytes(); // how the passphrase becomes a key
  reader.bytes();
  if (reader.uint32() !== 1) return null;
  const blob = reader.bytes();
  const known = describe(blob, encrypted ? "" : openSshComment(reader.bytes()));
  return known && { kind: "private", ...known, encrypted, text: true };
}

/** The comment of an OpenSSH private key without a passphrase: after the private fields. */
function openSshComment(secret: Buffer): string {
  try {
    const reader = new Reader(secret);
    reader.uint32(); // a random number, twice
    reader.uint32();
    const algorithm = reader.text();
    const fields = Object.hasOwn(TYPES, algorithm) ? TYPES[algorithm]!.privateFields : undefined;
    if (fields === undefined) return "";
    for (let i = 0; i < fields; i++) reader.bytes();
    return reader.text();
  } catch {
    return "";
  }
}

function readPutty(text: string): SshKeyInfo | null {
  if (!/^PuTTY-User-Key-File-[23]: /.test(text)) return null;
  const lines = text.split(/\r\n|\n|\r/);
  const value = (name: string) => lines.find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2);
  const at = lines.findIndex((line) => line.startsWith("Public-Lines: "));
  const count = Number(value("Public-Lines"));
  if (at < 0 || !Number.isInteger(count)) return null;
  const blob = Buffer.from(lines.slice(at + 1, at + 1 + count).join(""), "base64");
  const known = describe(blob, value("Comment"));
  return known && { kind: "private", ...known, encrypted: value("Encryption") !== "none", text: true };
}

function readPublicLine(text: string): SshKeyInfo | null {
  const line = /^(\S+)[ \t]+([A-Za-z0-9+/]+={0,2})(?:[ \t]+([^\r\n]*))?$/.exec(text);
  if (!line || !Object.hasOwn(TYPES, line[1]!)) return null;
  const blob = Buffer.from(line[2]!, "base64");
  if (new Reader(blob).text() !== line[1]) return null;
  const known = describe(blob, line[3]);
  return known && { kind: "public", ...known, encrypted: false, text: true };
}

const CURVES: Record<string, string> = { "P-256": "nistp256", "P-384": "nistp384", "P-521": "nistp521" };

/** A private key Node has read, as an SSH key; null if SSH has no such key (X25519, say). */
function fromKeyObject(key: KeyObject, isText: boolean): SshKeyInfo | null {
  const rest = { kind: "private", encrypted: false, text: isText } as const;
  if (key.asymmetricKeyType === "dsa") return { ...rest, type: "DSA", fingerprint: null, publicKey: null };
  if (!["rsa", "ec", "ed25519"].includes(key.asymmetricKeyType ?? "")) return null;
  const jwk = createPublicKey(key).export({ format: "jwk" });
  const part = (name: "n" | "e" | "x" | "y") => Buffer.from(jwk[name] ?? "", "base64url");
  // A number has a zero in front when its first bit is set, or it would be negative.
  const number = (n: Buffer) => (n[0]! & 0x80 ? Buffer.concat([Buffer.of(0), n]) : n);
  let blob: Buffer;
  if (jwk.kty === "RSA") blob = wire("ssh-rsa", number(part("e")), number(part("n")));
  else if (jwk.kty === "OKP") blob = wire("ssh-ed25519", part("x"));
  else {
    const curve = CURVES[jwk.crv ?? ""];
    if (!curve) return null;
    blob = wire(`ecdsa-sha2-${curve}`, curve, Buffer.concat([Buffer.of(4), part("x"), part("y")]));
  }
  const known = describe(blob);
  return known && { ...rest, ...known };
}

function readPem(text: string): SshKeyInfo | null {
  // One private key and nothing else: a certificate with its key is no SSH key. OpenSSL writes
  // the curve in a block of its own before an EC key.
  const pem =
    /^(?:-----BEGIN EC PARAMETERS-----[^-]+-----END EC PARAMETERS-----\s+)?-----BEGIN ((?:(RSA|EC|DSA|ENCRYPTED) )?PRIVATE KEY)-----([^-]+(?:-[^-]+)*)-----END \1-----$/.exec(
      text,
    );
  if (!pem) return null;
  const label = pem[2];
  if (label === "ENCRYPTED" || /^Proc-Type: 4,ENCRYPTED/m.test(pem[3]!)) {
    const type = label === "ENCRYPTED" ? null : label === "EC" ? "ECDSA" : label!;
    return { kind: "private", type, fingerprint: null, publicKey: null, encrypted: true, text: true };
  }
  return fromKeyObject(createPrivateKey(text.slice(text.indexOf(`-----BEGIN ${pem[1]}`))), true);
}

function readDer(bytes: Buffer): SshKeyInfo | null {
  if (bytes[0] !== 0x30) return null; // every DER key is a sequence
  for (const type of ["pkcs8", "pkcs1", "sec1"] as const) {
    try {
      return fromKeyObject(createPrivateKey({ key: bytes, format: "der", type }), false);
    } catch {
      // not this one
    }
  }
  return null;
}

/** What a file says if it is an SSH key; null if it isn't, or can't be read as one. */
export function readSshKey(bytes: Buffer): SshKeyInfo | null {
  try {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
    } catch {
      return readDer(bytes);
    }
    return readOpenSsh(text) ?? readPutty(text) ?? readPublicLine(text) ?? readPem(text) ?? readDer(bytes);
  } catch {
    return null;
  }
}
