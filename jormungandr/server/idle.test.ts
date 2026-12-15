// Starting on demand and stopping when idle: which socket to listen on, and when to stop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { listenTarget, stopWhenIdle } from "./idle.ts";

test("listens on the socket systemd hands over, else on HOST:PORT", () => {
  assert.deepEqual(listenTarget({ LISTEN_FDS: "1", LISTEN_PID: String(process.pid) }), { fd: 3 });
  assert.deepEqual(listenTarget({ LISTEN_FDS: "1" }), { fd: 3 });
  assert.deepEqual(listenTarget({ LISTEN_FDS: "1", LISTEN_PID: "1" }), { host: "127.0.0.1", port: 4018 }, "not ours");
  assert.deepEqual(listenTarget({ PORT: "5000" }), { host: "127.0.0.1", port: 5000 });
});

test("stops once nothing has been asked for long enough, never in the middle of an answer", async () => {
  let clock = 0;
  let release: () => void = () => {};
  const server = createServer((req, res) => {
    if (req.url === "/slow") release = () => res.end("done");
    else res.end("ok");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let busy = false;
  let stopped = false;
  stopWhenIdle(server, {
    idleMs: 1000,
    checkMs: 5,
    now: () => clock,
    busy: () => busy,
    onIdle: () => (stopped = true),
  });
  const wait = () => new Promise((done) => setTimeout(done, 30));

  await (await fetch(url)).text();
  clock = 500;
  await wait();
  assert.equal(stopped, false, "used recently");

  const slow = fetch(`${url}/slow`).then((r) => r.text());
  await wait();
  clock = 5000;
  await wait();
  assert.equal(stopped, false, "an answer is still being written");
  release();
  assert.equal(await slow, "done");

  busy = true;
  clock = 10_000;
  await wait();
  assert.equal(stopped, false, "work in hand");
  busy = false;
  await wait();
  assert.equal(stopped, true);
  await assert.rejects(fetch(url), "no longer listening");
});
