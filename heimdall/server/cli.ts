// The server command: makes the first admin, and is the way back in if every admin is locked out.
// It works on the database directly, so it needs a shell on the server, never the web.
//
//   sudo heimdall create-admin                       (on a server; the installer adds it)
//   pnpm --filter heimdall cli create-admin                (in development)
//
// Answers can be piped in, one per line, for scripts: printf '%s\n' name … | heimdall create-admin
import { createInterface } from "node:readline";
import { openDb } from "./db.ts";
import { hashPassword } from "./password.ts";
import { Sessions } from "./sessions.ts";
import { TIER_LABELS, isTier } from "./tiers.ts";
import { Tokens } from "./tokens.ts";
import { Users, emailProblem, nameProblem, passwordProblem, usernameProblem } from "./users.ts";

const USAGE = `Usage: heimdall <command>

  create-admin               make a new admin account (asks for username, name, email, password)
  set-tier <user> <tier>     move a user to free, 1, 2, 3 or admin (the only way to make an admin)
  reset-password <user>      set a new password, and sign that user out everywhere
  list-admins                print every admin`;

// ---- Questions on the terminal --------------------------------------------------------------

/** Lines piped in, when stdin isn't a terminal. */
let piped: string[] | undefined;
async function pipedLine(): Promise<string> {
  if (!piped) {
    piped = [];
    for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) piped.push(line);
  }
  const line = piped.shift();
  if (line === undefined) throw new Error("Not enough answers on stdin.");
  return line;
}

async function ask(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    process.stdout.write(question);
    const line = await pipedLine();
    process.stdout.write("\n");
    return line.trim();
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise<string>((resolve) => rl.question(question, resolve));
  rl.close();
  return answer.trim();
}

/** Asks without showing what is typed. */
async function askHidden(question: string): Promise<string> {
  const { stdin, stdout } = process;
  stdout.write(question);
  if (!stdin.isTTY) {
    const line = await pipedLine();
    stdout.write("\n");
    return line;
  }
  return new Promise((resolve) => {
    let value = "";
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.resume();
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          stdout.write("\n");
          process.exit(130);
        }
        value = ch === "\u007f" || ch === "\b" ? value.slice(0, -1) : value + ch;
      }
    };
    stdin.on("data", onData);
  });
}

/** Asks until the answer passes `check` (a terminal gets three tries; piped input one). */
async function askValid(question: string, check: (v: string) => string | null, hidden = false): Promise<string> {
  for (let tries = process.stdin.isTTY ? 3 : 1; tries > 0; tries--) {
    const value = hidden ? await askHidden(question) : await ask(question);
    const problem = check(value);
    if (!problem) return value;
    console.error(problem);
  }
  return fail("Giving up.");
}

async function askNewPassword(username: string): Promise<string> {
  const password = await askValid("Password: ", (p) => passwordProblem(p, username), true);
  if ((await askHidden("The same again: ")) !== password) fail("The passwords are different.");
  return password;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// ---- Commands -------------------------------------------------------------------------------

const db = openDb();
const users = new Users(db);
const audit = (action: string, target: string, detail = "") =>
  db
    .prepare("INSERT INTO audit (at, actor, action, target, detail) VALUES (?, 'server', ?, ?, ?)")
    .run(Date.now(), action, target, detail);

const [command, ...args] = process.argv.slice(2);

switch (command) {
  case "create-admin": {
    const username = (
      await askValid("Username: ", (u) => usernameProblem(u.toLowerCase(), { allowReserved: true }) ?? taken(u))
    ).toLowerCase();
    const name = await askValid("Name: ", nameProblem);
    const email = await askValid(
      "Email: ",
      (e) => emailProblem(e) ?? (users.byEmail(e) ? "That email has an account." : null),
    );
    const password = await askNewPassword(username);
    users.create({ username, name, email, passwordHash: await hashPassword(password), tier: "admin", confirmed: true });
    audit("created admin", username);
    console.log(`${username} is an admin. Sign in, then open the admin panel.`);
    break;
  }
  case "set-tier": {
    const [username, tier] = args;
    if (!username || !isTier(tier)) fail(USAGE);
    const user = users.byUsername(username) ?? fail(`No user ${username}.`);
    if (user.tier === "admin" && tier !== "admin" && users.admins().length === 1) {
      fail(`${username} is the only admin. Make another admin first.`);
    }
    users.setTier(user.id, tier);
    audit("changed plan", user.username, `${TIER_LABELS[user.tier]} → ${TIER_LABELS[tier]}`);
    console.log(`${user.username}: ${TIER_LABELS[user.tier]} → ${TIER_LABELS[tier]}.`);
    break;
  }
  case "reset-password": {
    const [username] = args;
    if (!username) fail(USAGE);
    const user = users.byUsername(username) ?? fail(`No user ${username}.`);
    const password = await askNewPassword(user.username);
    users.setPasswordHash(user.id, await hashPassword(password));
    users.confirmEmail(user.id);
    new Tokens(db).cancel(user.id, "email", "reset");
    const ended = new Sessions(db).endAllForUser(user.id);
    audit("reset password", user.username);
    console.log(`${user.username} has a new password; ${ended} session(s) ended.`);
    break;
  }
  case "list-admins": {
    const admins = users.admins();
    if (admins.length === 0) console.log("No admins yet. Make one with: heimdall create-admin");
    for (const a of admins) console.log(`${a.username}\t${a.name}\t${a.email}`);
    break;
  }
  default:
    console.log(USAGE);
    if (command && command !== "help" && command !== "--help") process.exit(1);
}

function taken(username: string): string | null {
  return users.byUsername(username) ? "That username is taken." : null;
}
