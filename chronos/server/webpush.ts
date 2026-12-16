// Web Push with nothing but node:crypto: a message encrypted for one browser (RFC 8291, the
// "aes128gcm" content coding of RFC 8188) and signed with Chronos's own key (VAPID, RFC 8292).
// The browser's push service only passes the bytes on; it can't read them.
import {
  createCipheriv,
  createECDH,
  createHmac,
  createPrivateKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  type JsonWebKey,
  type KeyObject,
} from "node:crypto";

export const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
export const fromB64url = (text: string) => Buffer.from(text, "base64url");

/** Chronos's VAPID key pair: the public key as browsers want it, the private one as a JWK. */
export interface VapidKeys {
  /** the uncompressed P-256 point (65 bytes), base64url: applicationServerKey */
  publicKey: string;
  /** JSON of the private key's JWK */
  privateKey: string;
}

export function generateVapidKeys(): VapidKeys {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const point = Buffer.concat([Buffer.from([4]), fromB64url(jwk.x!), fromB64url(jwk.y!)]);
  return { publicKey: b64url(point), privateKey: JSON.stringify(privateKey.export({ format: "jwk" })) };
}

/** A device's keys, as PushSubscription.toJSON() gives them. */
export interface DeviceKeys {
  p256dh: string;
  auth: string;
}

/** Whether the keys are the right size: a 65-byte uncompressed P-256 point and a 16-byte secret. */
export function validDeviceKeys(keys: DeviceKeys): boolean {
  const p = fromB64url(keys.p256dh);
  return p.length === 65 && p[0] === 4 && fromB64url(keys.auth).length === 16;
}

const hmac = (key: Uint8Array, data: Uint8Array) => createHmac("sha256", key).update(data).digest();
const RECORD_SIZE = 4096;

/**
 * Encrypts `plaintext` for one device (RFC 8291 §3.4): one record, with the header the push service
 * passes on. `salt` and `senderKey` are only given by tests; each message gets fresh ones.
 */
export function encrypt(
  plaintext: Uint8Array,
  device: DeviceKeys,
  test?: { salt: Uint8Array; senderPrivateKey: Uint8Array },
): Buffer {
  const uaPublic = fromB64url(device.p256dh);
  const authSecret = fromB64url(device.auth);
  const ecdh = createECDH("prime256v1");
  if (test) ecdh.setPrivateKey(test.senderPrivateKey);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const ecdhSecret = ecdh.computeSecret(uaPublic);
  const salt = test?.salt ?? randomBytes(16);

  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = hmac(hmac(authSecret, ecdhSecret), Buffer.concat([keyInfo, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);

  // The last (and only) record ends with the delimiter 0x02, then no padding.
  if (plaintext.length + 1 + 16 > RECORD_SIZE) throw new Error("A push message is at most 4079 bytes");
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const body = Buffer.concat([
    cipher.update(plaintext),
    cipher.update(Buffer.from([2])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);

  const header = Buffer.alloc(16 + 4 + 1);
  Buffer.from(salt).copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, body]);
}

/**
 * The Authorization header for a push service (RFC 8292): a JWT for the endpoint's origin, valid
 * for 12 hours, signed with Chronos's private key, and the public key beside it.
 */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, subject: string, now = Date.now()): string {
  const header = b64url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64url(
    Buffer.from(
      JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }),
    ),
  );
  const key: KeyObject = createPrivateKey({ key: JSON.parse(keys.privateKey) as JsonWebKey, format: "jwk" });
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${header}.${claims}.${b64url(signature)}, k=${keys.publicKey}`;
}

/**
 * The hosts of the push services browsers use: Google (Chrome, Edge on Android, most of Android),
 * Mozilla (Firefox), Apple (Safari), Microsoft (Edge on Windows). Chronos sends nowhere else, so a
 * subscription can't make the server post to any other address.
 */
const PUSH_HOSTS = [".googleapis.com", ".mozilla.com", ".push.apple.com", ".notify.windows.com"];

export function isPushEndpoint(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    PUSH_HOSTS.some((h) => url.hostname.endsWith(h))
  );
}

/** What a push service answered: delivered, gone for good (delete the subscription), or another failure. */
export type SendResult = { ok: true } | { ok: false; gone: boolean; error: string };

/** Sends one message to one device. `fetcher` is only replaced by tests. */
export async function sendPush(
  device: { endpoint: string } & DeviceKeys,
  payload: string,
  options: { keys: VapidKeys; subject: string; ttl: number; fetcher?: typeof fetch },
): Promise<SendResult> {
  const fetcher = options.fetcher ?? fetch;
  let res: Response;
  try {
    res = await fetcher(device.endpoint, {
      method: "POST",
      headers: {
        Authorization: vapidAuthorization(device.endpoint, options.keys, options.subject),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(options.ttl),
        Urgency: "high",
      },
      body: encrypt(Buffer.from(payload), device),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    return { ok: false, gone: false, error: err instanceof Error ? err.message : String(err) };
  }
  if (res.ok) return { ok: true };
  const text = (await res.text().catch(() => "")).slice(0, 200);
  return { ok: false, gone: res.status === 404 || res.status === 410, error: `${res.status} ${text}`.trim() };
}
