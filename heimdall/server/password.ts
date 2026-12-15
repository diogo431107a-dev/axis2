// Password hashing with scrypt (Node's built-in), the cost written into each hash so it can be
// raised later: a hash made with older settings is replaced at the user's next sign-in.
//
// Stored format: scrypt$N=131072,r=8,p=1$<salt base64url>$<key base64url>
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";

interface Params {
  N: number;
  r: number;
  p: number;
}

const KEY_LENGTH = 64;
// OWASP's recommendation for scrypt. About 0.3 s and 128 MiB per hash.
let current: Params = { N: 2 ** 17, r: 8, p: 1 };

/** Lowers the cost, for tests only: real hashes take long on purpose. */
export function setPasswordCostForTests(N: number): void {
  current = { ...current, N };
}

// At most this many hashes at once, so a burst of sign-ins can't exhaust the server's memory.
const MAX_PARALLEL = 2;
let running = 0;
const waiting: (() => void)[] = [];

async function scrypt(password: string, salt: Buffer, { N, r, p }: Params): Promise<Buffer> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
  try {
    return await new Promise((resolve, reject) => {
      scryptCallback(password, salt, KEY_LENGTH, { N, r, p, maxmem: 256 * N * r + 1024 * 1024 }, (err, key) =>
        err ? reject(err) : resolve(key),
      );
    });
  } finally {
    running--;
    waiting.shift()?.();
  }
}

const formatParams = ({ N, r, p }: Params) => `N=${N},r=${r},p=${p}`;

function parse(stored: string): { params: Params; salt: Buffer; key: Buffer } | null {
  const [scheme, paramText, salt, key] = stored.split("$");
  if (scheme !== "scrypt" || !paramText || !salt || !key) return null;
  const params = Object.fromEntries(paramText.split(",").map((kv) => kv.split("=") as [string, string]));
  const N = Number(params.N);
  const r = Number(params.r);
  const p = Number(params.p);
  if (![N, r, p].every((n) => Number.isInteger(n) && n > 0)) return null;
  return { params: { N, r, p }, salt: Buffer.from(salt, "base64url"), key: Buffer.from(key, "base64url") };
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, current);
  return `scrypt$${formatParams(current)}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parse(stored);
  if (!parsed) return false;
  const actual = await scrypt(password, parsed.salt, parsed.params);
  return actual.length === parsed.key.length && timingSafeEqual(actual, parsed.key);
}

/** Whether a hash was made with other settings than today's, and should be made again. */
export function needsRehash(stored: string): boolean {
  const parsed = parse(stored);
  return !parsed || formatParams(parsed.params) !== formatParams(current);
}

// Checked against when the username is unknown, so that answer takes as long as a wrong password.
let dummy: Promise<string> | undefined;
export async function burnTime(password: string): Promise<void> {
  dummy ??= hashPassword(randomBytes(16).toString("hex"));
  await verifyPassword(password, await dummy);
}
