import { generateKeyPairSync, randomBytes, type KeyObject } from "node:crypto";
import { describe, expect, it } from "vitest";
import { readSshKey } from "./sshkey.ts";

// Every key here is made by the test that uses it, so none is in this (public) repository.

const wire = (...parts: (string | Buffer)[]) =>
  Buffer.concat(
    parts.flatMap((part) => {
      const bytes = typeof part === "string" ? Buffer.from(part) : part;
      const length = Buffer.alloc(4);
      length.writeUInt32BE(bytes.length);
      return [length, bytes];
    }),
  );
const uint32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const lines = (b: Buffer, width: number) => b.toString("base64").replace(new RegExp(`(.{${width}})(?=.)`, "g"), "$1\n");

const PUBLIC = randomBytes(32);
const BLOB = wire("ssh-ed25519", PUBLIC);
const LINE = `ssh-ed25519 ${BLOB.toString("base64")}`;

/** An OpenSSH private key file, as PROTOCOL.key describes it. */
function openSsh(comment: string, encrypted = false, blob = BLOB): Buffer {
  const check = randomBytes(4);
  const secret = encrypted
    ? randomBytes(160)
    : Buffer.concat([check, check, wire("ssh-ed25519", PUBLIC, randomBytes(64), comment), Buffer.of(1, 2, 3)]);
  const body = Buffer.concat([
    Buffer.from("openssh-key-v1\0"),
    encrypted ? wire("aes256-ctr", "bcrypt", wire(randomBytes(16), "rounds")) : wire("none", "none", ""),
    uint32(1),
    wire(blob, secret),
  ]);
  return Buffer.from(
    `-----BEGIN OPENSSH PRIVATE KEY-----\n${lines(body, 70)}\n-----END OPENSSH PRIVATE KEY-----\n`,
    "latin1",
  );
}

function ppk(encryption: string, eol = "\r\n"): Buffer {
  const pub = lines(BLOB, 64).split("\n");
  return Buffer.from(
    [
      "PuTTY-User-Key-File-3: ssh-ed25519",
      `Encryption: ${encryption}`,
      "Comment: me@putty",
      `Public-Lines: ${pub.length}`,
      ...pub,
      "Private-Lines: 1",
      randomBytes(36).toString("base64"),
      `Private-MAC: ${randomBytes(32).toString("hex")}`,
      "",
    ].join(eol),
  );
}

const pem = (key: KeyObject, type: "pkcs1" | "pkcs8" | "sec1", passphrase?: string) =>
  Buffer.from(
    key.export({ format: "pem", type, ...(passphrase ? { cipher: "aes-256-cbc", passphrase } : {}) }) as string,
  );

describe("readSshKey", () => {
  it("reads an OpenSSH private key, with its comment", () => {
    expect(readSshKey(openSsh("me@laptop"))).toEqual({
      kind: "private",
      type: "ED25519",
      fingerprint: expect.stringMatching(/^SHA256:[A-Za-z0-9+/]{43}$/),
      publicKey: `${LINE} me@laptop`,
      encrypted: false,
      text: true,
    });
  });
  it("reads the public key of an OpenSSH private key with a passphrase", () => {
    expect(readSshKey(openSsh("", true))).toMatchObject({ type: "ED25519", publicKey: LINE, encrypted: true });
  });
  it("keeps a comment on one line", () => {
    expect(readSshKey(openSsh("a\nssh-rsa AAAA"))!.publicKey).toBe(`${LINE} a ssh-rsa AAAA`);
  });

  it.each([
    ["none", false],
    ["aes256-cbc", true],
  ])("reads PuTTY's .ppk, encryption %s", (encryption, encrypted) => {
    for (const eol of ["\r\n", "\n"]) {
      expect(readSshKey(ppk(encryption, eol))).toMatchObject({
        kind: "private",
        type: "ED25519",
        publicKey: `${LINE} me@putty`,
        encrypted,
      });
    }
  });

  it("reads a public key, and gives it the fingerprint of its private key", () => {
    const found = readSshKey(Buffer.from(`${LINE} me@laptop\n`));
    expect(found).toMatchObject({ kind: "public", type: "ED25519", publicKey: `${LINE} me@laptop`, encrypted: false });
    expect(found!.fingerprint).toBe(readSshKey(openSsh("x"))!.fingerprint);
  });

  it("reads PEM and DER keys alike, and names their size", () => {
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
    const ec = generateKeyPairSync("ec", { namedCurve: "P-384" }).privateKey;
    const ed = generateKeyPairSync("ed25519").privateKey;
    for (const [key, types, name] of [
      [rsa, ["pkcs1", "pkcs8"], "RSA 2048"],
      [ec, ["sec1", "pkcs8"], "ECDSA 384"],
      [ed, ["pkcs8"], "ED25519"],
    ] as const) {
      const found = types.flatMap((type) => [
        readSshKey(pem(key, type))!,
        { ...readSshKey(key.export({ format: "der", type } as never) as unknown as Buffer)!, text: true },
      ]);
      expect(found[0]).toMatchObject({ kind: "private", type: name, encrypted: false, text: true });
      for (const other of found) expect(other).toEqual(found[0]);
    }
    expect(readSshKey(rsa.export({ format: "der", type: "pkcs1" }))!.text).toBe(false);
  });

  it("says only that a PEM key has a passphrase", () => {
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
    const unknown = { kind: "private", fingerprint: null, publicKey: null, encrypted: true, text: true };
    expect(readSshKey(pem(rsa, "pkcs1", "secret"))).toEqual({ ...unknown, type: "RSA" });
    expect(readSshKey(pem(rsa, "pkcs8", "secret"))).toEqual({ ...unknown, type: null });
  });

  it("takes anything else for a plain file, and never throws", () => {
    const x25519 = generateKeyPairSync("x25519").privateKey;
    const secp256k1 = generateKeyPairSync("ec", { namedCurve: "secp256k1" }).privateKey;
    for (const bytes of [
      Buffer.alloc(0),
      Buffer.from("hello"),
      Buffer.from("0"),
      randomBytes(500),
      Buffer.concat([Buffer.of(0x30, 0x82, 1, 0), randomBytes(256)]),
      Buffer.from("ssh-ed25519 AAAA"),
      Buffer.from(`ssh-rsa ${BLOB.toString("base64")}`), // says one type, holds another
      Buffer.from(`${LINE} a\n${LINE} b\n`), // authorized_keys
      Buffer.from(`constructor ${wire("constructor", "x").toString("base64")}`),
      Buffer.from("PuTTY-User-Key-File-3: ssh-ed25519\r\nPublic-Lines: 99999999999\r\n"),
      openSsh("", true, wire("ssh-unknown", "x")),
      pem(x25519, "pkcs8"),
      pem(secp256k1, "pkcs8"),
      Buffer.from("-----BEGIN RSA PRIVATE KEY-----\nAAAA\n-----END RSA PRIVATE KEY-----\n"),
      Buffer.concat([Buffer.from("-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n"), openSsh("x")]),
    ]) {
      expect(readSshKey(bytes)).toBeNull();
    }
    // Cut short anywhere, a key is either still readable or no key.
    const whole = openSsh("me");
    for (let n = 0; n < whole.length; n += 7) expect(() => readSshKey(whole.subarray(0, n))).not.toThrow();
  });
});
