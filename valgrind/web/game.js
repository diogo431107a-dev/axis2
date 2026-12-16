import * as THREE from "three";
import * as E from "../shared/engine.js"; /* the deterministic battle engine — no rendering in there */

/* ============================================================
   0. Helpers
   ============================================================ */
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const easeIn = (k) => k * k;
const easeInOut = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
const $ = (s) => document.querySelector(s);

/* promise-based tweens driven by the render loop */
const tweens = [];
function tween(dur, fn, ease) {
  return new Promise((res) => tweens.push({ t: 0, dur: Math.max(0.0001, dur), fn, ease: ease || ((k) => k), res }));
}
function wait(ms) {
  return tween(ms / 1000, () => {});
}
function updateTweens(dt) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    tw.t += dt;
    const k = Math.min(1, tw.t / tw.dur);
    tw.fn(tw.ease(k), k);
    if (k >= 1) {
      tweens.splice(i, 1);
      tw.res();
    }
  }
}

/* ============================================================
   1. Audio — tiny synthesised SFX
   ============================================================ */
let actx = null,
  muted = false;
const SFX = {
  hit: { type: "square", f: 200, f2: 70, d: 0.13, v: 0.16 },
  crit: { type: "square", f: 340, f2: 90, d: 0.22, v: 0.2 },
  magic: { type: "sine", f: 380, f2: 900, d: 0.3, v: 0.14 },
  fire: { type: "sawtooth", f: 160, f2: 40, d: 0.32, v: 0.14 },
  ice: { type: "triangle", f: 1200, f2: 500, d: 0.26, v: 0.1 },
  bolt: { type: "square", f: 900, f2: 120, d: 0.18, v: 0.12 },
  heal: { type: "sine", f: 520, f2: 1050, d: 0.4, v: 0.12 },
  select: { type: "triangle", f: 620, f2: 720, d: 0.05, v: 0.07 },
  move: { type: "triangle", f: 420, f2: 460, d: 0.04, v: 0.05 },
  death: { type: "sawtooth", f: 220, f2: 40, d: 0.55, v: 0.14 },
  win: { type: "triangle", f: 520, f2: 1300, d: 0.7, v: 0.14 },
  lose: { type: "sawtooth", f: 240, f2: 60, d: 0.9, v: 0.14 },
  lvl: { type: "sine", f: 700, f2: 1400, d: 0.45, v: 0.12 },
};
function sfx(name) {
  if (muted) return;
  const p = SFX[name];
  if (!p) return;
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime,
      o = actx.createOscillator(),
      g = actx.createGain();
    o.type = p.type;
    o.frequency.setValueAtTime(p.f, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, p.f2), t + p.d);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(p.v, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0005, t + p.d);
    o.connect(g);
    g.connect(actx.destination);
    o.start(t);
    o.stop(t + p.d + 0.03);
  } catch {
    // no sound in this browser: play on silently
  }
}

/* ============================================================
   2. Renderer / scene / camera
   ============================================================ */
const canvas = $("#c");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
(function () {
  const cv = document.createElement("canvas");
  cv.width = 4;
  cv.height = 256;
  const g = cv.getContext("2d").createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#241a4a");
  g.addColorStop(0.42, "#140f2a");
  g.addColorStop(1, "#05050a");
  const cx = cv.getContext("2d");
  cx.fillStyle = g;
  cx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  scene.background = tex;
})();
scene.fog = new THREE.Fog(0x06060d, 20, 54);

const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 220);
const camTarget = new THREE.Vector3(0.7, 1.6, 0);
let camYaw = -0.16,
  camPitch = 0.32,
  camDist = 18.4,
  shake = 0;

function resize() {
  const w = innerWidth,
    h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

/* lights */
scene.add(new THREE.HemisphereLight(0x8a93ff, 0x2d2136, 0.85));
const key = new THREE.DirectionalLight(0xffe8c6, 1.85);
key.position.set(-9, 15, 8);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
const sc = key.shadow.camera;
sc.left = -18;
sc.right = 18;
sc.top = 18;
sc.bottom = -18;
sc.near = 1;
sc.far = 48;
key.shadow.bias = -0.0012;
scene.add(key);
const rim = new THREE.DirectionalLight(0x8a6cff, 0.8);
rim.position.set(10, 8, -11);
scene.add(rim);
const fill = new THREE.DirectionalLight(0xbfd2ff, 0.55);
fill.position.set(0, 6, 16);
scene.add(fill);
const emberLight = new THREE.PointLight(0xff7a2e, 0, 16, 2);
emberLight.position.set(0, 2.5, 0);
scene.add(emberLight);

/* ============================================================
   3. Arena
   ============================================================ */
const braziers = [];
const arena = new THREE.Group();
scene.add(arena);
{
  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(9.9, 10.3, 0.7, 64),
    new THREE.MeshStandardMaterial({ color: 0x2b2436, roughness: 0.92, metalness: 0.05 }),
  );
  disc.position.y = -0.35;
  disc.receiveShadow = true;
  arena.add(disc);

  const inlay = new THREE.Mesh(
    new THREE.CylinderGeometry(8.5, 8.5, 0.06, 64),
    new THREE.MeshStandardMaterial({ color: 0x3a3049, roughness: 0.7 }),
  );
  inlay.position.y = 0.015;
  inlay.receiveShadow = true;
  arena.add(inlay);

  for (const r of [2.6, 5.2, 7.9]) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(r, 0.045, 8, 96),
      new THREE.MeshStandardMaterial({ color: 0xe8c167, emissive: 0x6a4b14, roughness: 0.4, metalness: 0.6 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.07;
    arena.add(ring);
  }
  /* rune glyphs around the circle */
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const g = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.035, 0.14),
      new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xff9a3c, emissiveIntensity: 0.7, roughness: 0.5 }),
    );
    g.position.set(Math.cos(a) * 6.6, 0.08, Math.sin(a) * 6.6);
    g.rotation.y = -a;
    arena.add(g);
  }
  /* pillars */
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.26,
      R = 22.5,
      h = rnd(5.5, 10.5);
    const p = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.78, h, 10),
      new THREE.MeshStandardMaterial({ color: 0x332b42, roughness: 0.95 }),
    );
    shaft.position.y = h / 2;
    shaft.castShadow = true;
    p.add(shaft);
    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.42, 1.9),
      new THREE.MeshStandardMaterial({ color: 0x3d3450, roughness: 0.9 }),
    );
    cap.position.y = h + 0.2;
    p.add(cap);
    const fire = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xffb259, emissive: 0xff6a1e, emissiveIntensity: 2.4 }),
    );
    fire.position.y = h + 0.68;
    p.add(fire);
    p.userData.fire = fire;
    const pl = new THREE.PointLight(0xff8a3c, 1.5, 18, 2);
    pl.position.y = h + 0.7;
    p.add(pl);
    p.position.set(Math.cos(a) * R, -0.3, Math.sin(a) * R);
    arena.add(p);
    braziers.push(p);
  }
  /* central sigil */
  {
    const sig = new THREE.Group();
    sig.position.y = 0.05;
    arena.add(sig);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(2.3, 0.03, 0.1),
        new THREE.MeshStandardMaterial({ color: 0xe8c167, emissive: 0x7a5516, emissiveIntensity: 0.8, roughness: 0.5 }),
      );
      bar.position.set(Math.cos(a) * 1.15, 0, Math.sin(a) * 1.15);
      bar.rotation.y = -a + Math.PI / 2;
      sig.add(bar);
    }
    const eye = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.05, 8, 40),
      new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xff9a3c, emissiveIntensity: 0.9, roughness: 0.4 }),
    );
    eye.rotation.x = Math.PI / 2;
    sig.add(eye);
  }
  /* starfield */
  const pts = [],
    N = 900;
  for (let i = 0; i < N; i++) {
    const r = rnd(40, 95),
      th = rnd(0, Math.PI * 2),
      ph = rnd(0.15, 1.2);
    pts.push(Math.cos(th) * Math.sin(ph) * r, Math.cos(ph) * r * 0.9 + 6, Math.sin(th) * Math.sin(ph) * r);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  scene.add(
    new THREE.Points(
      sg,
      new THREE.PointsMaterial({
        color: 0xaeb6ff,
        size: 0.42,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.8,
        fog: false,
      }),
    ),
  );
}

/* ============================================================
   4. Particles & effects
   ============================================================ */
const PGEO = new THREE.SphereGeometry(0.12, 6, 5);
const PGEO2 = new THREE.BoxGeometry(0.16, 0.16, 0.16);
const matCache = {};
function basic(color) {
  if (!matCache[color]) matCache[color] = new THREE.MeshBasicMaterial({ color });
  return matCache[color];
}
const particles = [];
function burst(pos, color, count, o = {}) {
  const spd = o.spd || 5,
    up = o.up !== undefined ? o.up : 3,
    life = o.life || 0.65,
    size = o.size || 1,
    g = o.g !== undefined ? o.g : 9;
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(o.cube ? PGEO2 : PGEO, basic(color));
    m.position.copy(pos);
    m.position.x += rnd(-0.3, 0.3);
    m.position.y += rnd(-0.3, 0.3);
    m.position.z += rnd(-0.3, 0.3);
    const s = size * rnd(0.5, 1.4);
    m.scale.setScalar(s);
    scene.add(m);
    particles.push({
      m,
      s,
      g,
      v: new THREE.Vector3(rnd(-1, 1) * spd, rnd(0.2, 1) * up, rnd(-1, 1) * spd),
      t: 0,
      life: life * rnd(0.7, 1.3),
      spin: new THREE.Vector3(rnd(-6, 6), rnd(-6, 6), rnd(-6, 6)),
    });
  }
}
function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.t += dt;
    const k = p.t / p.life;
    if (k >= 1) {
      scene.remove(p.m);
      particles.splice(i, 1);
      continue;
    }
    p.v.y -= p.g * dt;
    p.m.position.addScaledVector(p.v, dt);
    p.m.rotation.x += p.spin.x * dt;
    p.m.rotation.y += p.spin.y * dt;
    p.m.scale.setScalar(p.s * (1 - k));
  }
}
function flashScreen(a = 0.3, ms = 220) {
  const f = $("#flash");
  f.style.transition = "none";
  f.style.opacity = a;
  requestAnimationFrame(() => {
    f.style.transition = `opacity ${ms}ms ease-out`;
    f.style.opacity = 0;
  });
}
function ring(pos, color, r0, r1, dur, thick = 0.09) {
  const m = new THREE.Mesh(
    new THREE.TorusGeometry(1, thick, 8, 48),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }),
  );
  m.rotation.x = Math.PI / 2;
  m.position.copy(pos);
  scene.add(m);
  tween(dur, (k) => {
    const r = r0 + (r1 - r0) * easeOut(k);
    m.scale.setScalar(r);
    m.material.opacity = 0.9 * (1 - k);
  }).then(() => {
    scene.remove(m);
    m.geometry.dispose();
    m.material.dispose();
  });
}
async function projectile(from, to, color, o = {}) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(o.r || 0.3, 14, 12), new THREE.MeshBasicMaterial({ color }));
  const light = new THREE.PointLight(color, 2.2, 8, 2);
  m.add(light);
  scene.add(m);
  const dur = o.dur || 0.42,
    arc = o.arc !== undefined ? o.arc : 1.6;
  let acc = 0;
  await tween(dur, (k) => {
    m.position.lerpVectors(from, to, k);
    m.position.y += Math.sin(k * Math.PI) * arc;
    acc += 1;
    if (acc % 2 === 0) burst(m.position, color, 1, { spd: 0.4, up: 0.3, life: 0.3, size: 0.7, g: 1 });
  });
  scene.remove(m);
  return m.position;
}
function shakeCam(a) {
  shake = Math.max(shake, a);
}

/* ============================================================
   5. Model building
   ============================================================ */
function sm(color, o = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.08, ...o });
}
function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}
function collectMats(root) {
  const out = [];
  root.traverse((o) => {
    if (o.isMesh && o.material && o.material.emissive && !out.includes(o.material)) out.push(o.material);
  });
  return out;
}

/* --- hero / humanoid --- */
function buildHumanoid(c) {
  const g = new THREE.Group();
  const P = sm(c.primary),
    S = sm(c.secondary),
    SK = sm(c.skin, { roughness: 0.85 }),
    H = sm(c.hair, { roughness: 0.9 });
  const M = sm(0x9aa3b2, { metalness: 0.75, roughness: 0.3 });

  const legL = mesh(new THREE.BoxGeometry(0.28, 0.95, 0.3), S, -0.21, 0.5, 0);
  const legR = mesh(new THREE.BoxGeometry(0.28, 0.95, 0.3), S, 0.21, 0.5, 0);
  g.add(legL, legR);
  g.add(mesh(new THREE.BoxGeometry(0.34, 0.2, 0.42), sm(0x2c2230), -0.21, 0.07, 0.04));
  g.add(mesh(new THREE.BoxGeometry(0.34, 0.2, 0.42), sm(0x2c2230), 0.21, 0.07, 0.04));

  const torso = mesh(new THREE.CapsuleGeometry(0.36, 0.56, 8, 14), P, 0, 1.42, 0);
  torso.scale.set(1, 1, 0.82);
  g.add(torso);
  g.add(mesh(new THREE.BoxGeometry(0.78, 0.12, 0.52), sm(0x3a2d1c, { metalness: 0.5, roughness: 0.5 }), 0, 1.08, 0));
  g.add(mesh(new THREE.CapsuleGeometry(0.17, 0.1, 6, 10), c.plate ? M : S, -0.46, 1.76, 0));
  g.add(mesh(new THREE.CapsuleGeometry(0.17, 0.1, 6, 10), c.plate ? M : S, 0.46, 1.76, 0));

  const head = new THREE.Group();
  head.position.y = 2.12;
  g.add(head);
  head.add(mesh(new THREE.SphereGeometry(0.27, 18, 16), SK));
  const hair = mesh(new THREE.SphereGeometry(0.285, 18, 14), H, 0, 0.05, -0.02);
  hair.scale.set(1, 0.86, 1);
  head.add(hair);
  if (c.hood) {
    const hd = mesh(new THREE.ConeGeometry(0.38, 0.6, 14), sm(c.primary), 0, 0.22, -0.04);
    head.add(hd);
  }
  if (c.helm) {
    const hm = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.26, 16), M, 0, 0.08, 0);
    head.add(hm);
    head.add(
      mesh(new THREE.BoxGeometry(0.56, 0.07, 0.07), sm(0xe8c167, { metalness: 0.8, roughness: 0.25 }), 0, 0.2, 0),
    );
  }
  /* eyes */
  const eye = sm(0x12101a, { roughness: 0.3 });
  head.add(mesh(new THREE.SphereGeometry(0.045, 8, 8), eye, -0.1, -0.01, 0.245));
  head.add(mesh(new THREE.SphereGeometry(0.045, 8, 8), eye, 0.1, -0.01, 0.245));

  /* arms pivot at shoulder */
  const armL = new THREE.Group();
  armL.position.set(-0.5, 1.72, 0);
  g.add(armL);
  armL.add(mesh(new THREE.CapsuleGeometry(0.1, 0.5, 6, 10), SK, 0, -0.34, 0));
  const armR = new THREE.Group();
  armR.position.set(0.5, 1.72, 0);
  g.add(armR);
  armR.add(mesh(new THREE.CapsuleGeometry(0.1, 0.5, 6, 10), SK, 0, -0.34, 0));

  /* weapon */
  const wep = new THREE.Group();
  wep.position.set(0, -0.62, 0.06);
  armR.add(wep);
  if (c.weapon === "sword") {
    wep.add(mesh(new THREE.BoxGeometry(0.1, 1.5, 0.03), sm(0xdfe6f2, { metalness: 0.9, roughness: 0.18 }), 0, 0.62, 0));
    wep.add(
      mesh(new THREE.BoxGeometry(0.44, 0.09, 0.12), sm(0xe8c167, { metalness: 0.85, roughness: 0.25 }), 0, -0.06, 0),
    );
    wep.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 8), sm(0x3b2a18), 0, -0.22, 0));
  } else if (c.weapon === "staff") {
    wep.add(mesh(new THREE.CylinderGeometry(0.045, 0.055, 2.1, 8), sm(0x5a3c22), 0, 0.6, 0));
    const orb = mesh(
      new THREE.SphereGeometry(0.17, 16, 14),
      new THREE.MeshStandardMaterial({
        color: c.orb || 0x8ad8ff,
        emissive: c.orb || 0x8ad8ff,
        emissiveIntensity: 1.9,
        roughness: 0.2,
      }),
      0,
      1.7,
      0,
    );
    wep.add(orb);
    wep.userData.orb = orb;
    const ol = new THREE.PointLight(c.orb || 0x8ad8ff, 1.1, 5, 2);
    ol.position.y = 1.7;
    wep.add(ol);
  } else if (c.weapon === "dagger") {
    wep.add(mesh(new THREE.ConeGeometry(0.08, 0.72, 4), sm(0xd8e2f0, { metalness: 0.9, roughness: 0.2 }), 0, 0.36, 0));
    wep.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.22, 8), sm(0x2b2030), 0, -0.06, 0));
  } else if (c.weapon === "mace") {
    wep.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.0, 8), sm(0x4a3524), 0, 0.42, 0));
    wep.add(mesh(new THREE.IcosahedronGeometry(0.22, 0), sm(0xc9ccd6, { metalness: 0.7, roughness: 0.4 }), 0, 1.0, 0));
  } else if (c.weapon === "club") {
    wep.add(mesh(new THREE.CylinderGeometry(0.08, 0.17, 0.95, 7), sm(0x6b4b2a, { roughness: 1 }), 0, 0.4, 0));
  }
  /* shield */
  if (c.shield) {
    const sh = new THREE.Group();
    sh.position.set(0, -0.5, 0.12);
    armL.add(sh);
    sh.add(
      mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 6), sm(0x6b7384, { metalness: 0.7, roughness: 0.35 }), 0, 0, 0),
      mesh(new THREE.SphereGeometry(0.12, 12, 10), sm(0xe8c167, { metalness: 0.9, roughness: 0.2 }), 0, 0.06, 0),
    );
    sh.rotation.x = Math.PI / 2;
    sh.rotation.z = 0.1;
  }
  /* cape */
  let cape = null;
  if (c.cape) {
    cape = mesh(new THREE.BoxGeometry(0.78, 1.15, 0.06), sm(c.cape, { roughness: 0.95 }), 0, 1.32, -0.34);
    g.add(cape);
  }
  g.scale.setScalar(c.scale || 1);
  return {
    group: g,
    parts: { armR, armL, head, torso, legL, legR, cape, wep },
    mats: collectMats(g),
    h: (c.scale || 1) * 2.5,
    idle(t) {
      g.position.y = Math.sin(t * 1.9 + this.seed) * 0.045;
      armR.rotation.x = Math.sin(t * 1.6 + this.seed) * 0.1 - 0.06;
      armL.rotation.x = -Math.sin(t * 1.6 + this.seed) * 0.1 - 0.06;
      head.rotation.y = Math.sin(t * 0.7 + this.seed) * 0.18;
      if (cape) cape.rotation.x = -0.08 + Math.sin(t * 1.3 + this.seed) * 0.05;
    },
    seed: rnd(0, 6),
  };
}

/* --- monsters --- */
function buildSlime(c) {
  const g = new THREE.Group();
  const body = mesh(
    new THREE.SphereGeometry(0.82, 22, 18),
    new THREE.MeshStandardMaterial({
      color: c.color,
      roughness: 0.25,
      metalness: 0.1,
      transparent: true,
      opacity: 0.86,
      emissive: c.color,
      emissiveIntensity: 0.22,
    }),
    0,
    0.72,
    0,
  );
  body.scale.set(1.15, 0.86, 1.05);
  g.add(body);
  const eye = sm(0x0d0b14, { roughness: 0.2 });
  g.add(mesh(new THREE.SphereGeometry(0.1, 10, 10), eye, -0.26, 0.86, 0.68));
  g.add(mesh(new THREE.SphereGeometry(0.1, 10, 10), eye, 0.26, 0.86, 0.68));
  g.add(mesh(new THREE.SphereGeometry(0.05, 8, 8), sm(0xffffff), -0.29, 0.91, 0.74));
  g.add(mesh(new THREE.SphereGeometry(0.05, 8, 8), sm(0xffffff), 0.23, 0.91, 0.74));
  g.scale.setScalar(c.scale || 1);
  return {
    group: g,
    parts: { armR: g, head: body, torso: body },
    mats: collectMats(g),
    h: (c.scale || 1) * 1.7,
    idle(t) {
      const w = Math.sin(t * 3.2 + this.seed) * 0.1;
      body.scale.set(1.15 + w, 0.86 - w * 0.8, 1.05 + w);
      g.position.y = Math.abs(Math.sin(t * 1.6 + this.seed)) * 0.1;
    },
    seed: rnd(0, 6),
  };
}
function buildWolf(c) {
  const g = new THREE.Group();
  const F = sm(c.color, { roughness: 0.95 }),
    D = sm(c.dark || 0x2a2330, { roughness: 0.95 });
  const body = mesh(new THREE.CapsuleGeometry(0.44, 0.95, 8, 14), F, 0, 1.05, 0.05);
  body.rotation.x = Math.PI / 2;
  body.scale.set(1, 0.92, 1);
  g.add(body);
  const head = new THREE.Group();
  head.position.set(0, 1.32, 0.86);
  g.add(head);
  head.add(mesh(new THREE.BoxGeometry(0.46, 0.42, 0.5), F, 0, 0, 0));
  const snout = mesh(new THREE.BoxGeometry(0.24, 0.2, 0.34), D, 0, -0.08, 0.36);
  head.add(snout);
  head.add(mesh(new THREE.ConeGeometry(0.12, 0.3, 5), F, -0.17, 0.3, -0.02));
  head.add(mesh(new THREE.ConeGeometry(0.12, 0.3, 5), F, 0.17, 0.3, -0.02));
  const eye = new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xffae2b, emissiveIntensity: 2 });
  head.add(mesh(new THREE.SphereGeometry(0.055, 8, 8), eye, -0.14, 0.06, 0.25));
  head.add(mesh(new THREE.SphereGeometry(0.055, 8, 8), eye, 0.14, 0.06, 0.25));
  for (const [x, z] of [
    [-0.3, 0.5],
    [0.3, 0.5],
    [-0.3, -0.5],
    [0.3, -0.5],
  ])
    g.add(mesh(new THREE.CapsuleGeometry(0.1, 0.6, 6, 8), D, x, 0.44, z));
  const tail = mesh(new THREE.CapsuleGeometry(0.1, 0.6, 6, 8), F, 0, 1.2, -0.9);
  tail.rotation.x = -0.9;
  g.add(tail);
  g.scale.setScalar(c.scale || 1);
  return {
    group: g,
    parts: { armR: head, head, torso: body },
    mats: collectMats(g),
    h: (c.scale || 1) * 1.95,
    idle(t) {
      g.position.y = Math.sin(t * 2.4 + this.seed) * 0.04;
      head.rotation.x = Math.sin(t * 1.5 + this.seed) * 0.1;
      tail.rotation.z = Math.sin(t * 3.4 + this.seed) * 0.35;
    },
    seed: rnd(0, 6),
  };
}
function buildGolem(c) {
  const g = new THREE.Group();
  const R = sm(c.color, { roughness: 1, metalness: 0.02 });
  const core = new THREE.MeshStandardMaterial({ color: 0xff9a3c, emissive: 0xff6a1e, emissiveIntensity: 2.4 });
  g.add(mesh(new THREE.BoxGeometry(1.5, 1.5, 1.1), R, 0, 1.75, 0));
  g.add(mesh(new THREE.BoxGeometry(1.2, 0.5, 0.9), R, 0, 0.75, 0));
  g.add(mesh(new THREE.BoxGeometry(0.52, 0.9, 0.6), R, -0.38, 0.4, 0));
  g.add(mesh(new THREE.BoxGeometry(0.52, 0.9, 0.6), R, 0.38, 0.4, 0));
  const head = mesh(new THREE.BoxGeometry(0.8, 0.7, 0.75), R, 0, 2.9, 0);
  g.add(head);
  head.add(mesh(new THREE.SphereGeometry(0.09, 10, 10), core, -0.19, 0.04, 0.4));
  head.add(mesh(new THREE.SphereGeometry(0.09, 10, 10), core, 0.19, 0.04, 0.4));
  const c1 = mesh(new THREE.IcosahedronGeometry(0.3, 0), core, 0, 1.9, 0.56);
  g.add(c1);
  const cl = new THREE.PointLight(0xff7a2e, 1.6, 7, 2);
  cl.position.set(0, 1.9, 0.8);
  g.add(cl);
  const armR = new THREE.Group();
  armR.position.set(1.0, 2.3, 0);
  g.add(armR);
  armR.add(mesh(new THREE.BoxGeometry(0.6, 1.5, 0.6), R, 0, -0.75, 0));
  armR.add(mesh(new THREE.BoxGeometry(0.85, 0.75, 0.8), R, 0, -1.7, 0));
  const armL = new THREE.Group();
  armL.position.set(-1.0, 2.3, 0);
  g.add(armL);
  armL.add(mesh(new THREE.BoxGeometry(0.6, 1.5, 0.6), R, 0, -0.75, 0));
  armL.add(mesh(new THREE.BoxGeometry(0.85, 0.75, 0.8), R, 0, -1.7, 0));
  g.scale.setScalar(c.scale || 1);
  return {
    group: g,
    parts: { armR, armL, head, torso: head },
    mats: collectMats(g),
    h: (c.scale || 1) * 3.6,
    idle(t) {
      g.position.y = Math.sin(t * 1.1 + this.seed) * 0.05;
      c1.rotation.y += 0.012;
      c1.rotation.x += 0.008;
      armR.rotation.x = Math.sin(t * 1.1 + this.seed) * 0.07;
      armL.rotation.x = -Math.sin(t * 1.1 + this.seed) * 0.07;
    },
    seed: rnd(0, 6),
  };
}
function buildDragon(c) {
  const g = new THREE.Group();
  const S = sm(c.color, { roughness: 0.6, metalness: 0.2 }),
    B = sm(c.belly || 0x6a2a1c, { roughness: 0.8 });
  const glow = new THREE.MeshStandardMaterial({ color: 0xffb259, emissive: 0xff5a14, emissiveIntensity: 2.2 });
  const body = mesh(new THREE.CapsuleGeometry(1.0, 1.7, 10, 18), S, 0, 2.3, -0.25);
  body.rotation.x = Math.PI / 2;
  body.scale.set(1.05, 0.9, 1);
  g.add(body);
  const belly = mesh(new THREE.CapsuleGeometry(0.72, 1.3, 8, 14), B, 0, 1.78, -0.1);
  belly.rotation.x = Math.PI / 2;
  belly.scale.set(0.9, 0.62, 1);
  g.add(belly);
  const neck = new THREE.Group();
  neck.position.set(0, 3.1, 0.6);
  g.add(neck);
  for (let i = 0; i < 3; i++) {
    const sgm = mesh(new THREE.CapsuleGeometry(0.4 - i * 0.05, 0.46, 8, 12), S, 0, i * 0.46, i * 0.34);
    sgm.rotation.x = -0.62;
    neck.add(sgm);
  }
  const head = new THREE.Group();
  head.position.set(0, 1.5, 1.1);
  neck.add(head);
  head.add(mesh(new THREE.BoxGeometry(0.72, 0.6, 0.9), S, 0, 0, 0));
  head.add(mesh(new THREE.BoxGeometry(0.42, 0.34, 0.56), S, 0, -0.14, 0.66));
  head.add(mesh(new THREE.ConeGeometry(0.12, 0.62, 6), S, -0.26, 0.38, -0.18));
  head.add(mesh(new THREE.ConeGeometry(0.12, 0.62, 6), S, 0.26, 0.38, -0.18));
  head.add(mesh(new THREE.SphereGeometry(0.1, 10, 10), glow, -0.26, 0.1, 0.42));
  head.add(mesh(new THREE.SphereGeometry(0.1, 10, 10), glow, 0.26, 0.1, 0.42));
  const mouth = new THREE.PointLight(0xff5a14, 0, 8, 2);
  mouth.position.set(0, -0.1, 1.0);
  head.add(mouth);
  /* wings */
  const wingMat = new THREE.MeshStandardMaterial({
    color: c.wing || 0x7a2d22,
    roughness: 0.88,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.96,
  });
  const shp = new THREE.Shape();
  shp.moveTo(0, 0);
  shp.lineTo(0.9, 1.5);
  shp.lineTo(2.3, 2.5);
  shp.lineTo(3.5, 2.9);
  shp.quadraticCurveTo(2.7, 1.9, 2.5, 1.1);
  shp.quadraticCurveTo(1.9, 1.35, 1.6, 0.55);
  shp.quadraticCurveTo(1.1, 0.85, 0.85, 0.1);
  shp.quadraticCurveTo(0.5, 0.35, 0, 0);
  const wingGeo = new THREE.ShapeGeometry(shp);
  const spars = [
    [3.5, 2.9],
    [2.5, 1.1],
    [1.6, 0.55],
  ];
  const wings = [];
  for (const sgn of [-1, 1]) {
    const w = new THREE.Group();
    w.position.set(sgn * 0.72, 3.25, -0.45);
    g.add(w);
    const inner = new THREE.Group();
    w.add(inner);
    const membrane = new THREE.Mesh(wingGeo, wingMat);
    membrane.castShadow = true;
    inner.add(membrane);
    for (const [bx, by] of spars) {
      const len = Math.hypot(bx, by);
      const bone = mesh(new THREE.CylinderGeometry(0.065, 0.04, len, 6), S, bx / 2, by / 2, 0.02);
      bone.rotation.z = Math.atan2(by, bx) - Math.PI / 2;
      inner.add(bone);
    }
    inner.scale.x = sgn;
    w.rotation.y = sgn * -0.55;
    w.rotation.z = sgn * 0.12;
    wings.push(w);
  }
  /* legs & tail */
  for (const [x, z] of [
    [-0.78, 0.75],
    [0.78, 0.75],
    [-0.8, -0.8],
    [0.8, -0.8],
  ]) {
    g.add(mesh(new THREE.CapsuleGeometry(0.24, 0.9, 8, 10), S, x, 1.0, z));
    g.add(mesh(new THREE.BoxGeometry(0.4, 0.2, 0.52), S, x, 0.42, z + 0.12));
  }
  const tail = new THREE.Group();
  tail.position.set(0, 2.2, -1.5);
  g.add(tail);
  for (let i = 0; i < 5; i++) {
    const t = mesh(new THREE.CapsuleGeometry(0.36 - i * 0.06, 0.52, 8, 10), S, 0, -i * 0.14, -i * 0.56);
    t.rotation.x = Math.PI / 2 - 0.22;
    tail.add(t);
  }
  const tip = mesh(new THREE.ConeGeometry(0.24, 0.8, 6), S, 0, -0.72, -3.0);
  tip.rotation.x = -Math.PI / 2 + 0.22;
  tail.add(tip);
  g.scale.setScalar(c.scale || 1);
  return {
    group: g,
    parts: { armR: head, head, torso: body, neck, mouth },
    mats: collectMats(g),
    h: (c.scale || 1) * 5.4,
    idle(t) {
      g.position.y = Math.sin(t * 1.05 + this.seed) * 0.12;
      neck.rotation.x = Math.sin(t * 0.9 + this.seed) * 0.07 - 0.05;
      head.rotation.x = Math.sin(t * 1.2 + this.seed) * 0.08;
      wings[0].rotation.z = -0.12 - Math.sin(t * 1.25) * 0.16;
      wings[1].rotation.z = 0.12 + Math.sin(t * 1.25) * 0.16;
      tail.rotation.y = Math.sin(t * 0.8 + this.seed) * 0.16;
    },
    seed: rnd(0, 6),
  };
}

/* ============================================================
   6. Visuals — everything the engine deliberately knows nothing about
   ============================================================ */
const VIS = {
  brand: {
    css: "#6f8de0",
    model: () =>
      buildHumanoid({
        primary: 0x4166bb,
        secondary: 0x6c7691,
        skin: 0xe0b183,
        hair: 0x45331f,
        weapon: "sword",
        shield: true,
        plate: true,
        helm: true,
        cape: 0xa8323f,
        scale: 1.2,
      }),
  },
  sera: {
    css: "#c58bff",
    model: () =>
      buildHumanoid({
        primary: 0x7b3fb5,
        secondary: 0x4a2770,
        skin: 0xeec7a3,
        hair: 0xf0ebff,
        weapon: "staff",
        orb: 0xc58bff,
        hood: true,
        cape: 0x4a2770,
        scale: 1.16,
      }),
  },
  lio: {
    css: "#9bffc6",
    model: () =>
      buildHumanoid({
        primary: 0xf2ecda,
        secondary: 0xc7b995,
        skin: 0xd09468,
        hair: 0x33283d,
        weapon: "mace",
        shield: false,
        cape: 0xe4ca70,
        scale: 1.18,
      }),
  },
  kai: {
    css: "#ffc45e",
    model: () =>
      buildHumanoid({
        primary: 0x3d4d63,
        secondary: 0x252e3d,
        skin: 0xd9a375,
        hair: 0x1b1722,
        weapon: "dagger",
        hood: true,
        cape: 0x2c3a4d,
        scale: 1.16,
      }),
  },
  slime: { css: "#ff9f6b", model: () => buildSlime({ color: 0xff8a56, scale: 1.05 }) },
  goblin: {
    css: "#8fd06b",
    model: () =>
      buildHumanoid({
        primary: 0x4e7a3a,
        secondary: 0x30491f,
        skin: 0x7fae5c,
        hair: 0x241a10,
        weapon: "club",
        scale: 0.88,
      }),
  },
  wolf: { css: "#a9b4d6", model: () => buildWolf({ color: 0x6c7794, dark: 0x343a52, scale: 1.05 }) },
  shaman: {
    css: "#b07aff",
    model: () =>
      buildHumanoid({
        primary: 0x45306b,
        secondary: 0x2a1c42,
        skin: 0xa89a86,
        hair: 0xd8d2e6,
        weapon: "staff",
        orb: 0xb07aff,
        hood: true,
        scale: 1.02,
        cape: 0x2a1c42,
      }),
  },
  golem: { css: "#c6c0b2", model: () => buildGolem({ color: 0x7d7365, scale: 0.86 }) },
  dragon: {
    css: "#ff6b57",
    model: () => buildDragon({ color: 0x8e3126, belly: 0xc26b41, wing: 0x6e2a20, scale: 0.95 }),
  },
};
const EL = {
  phys: { c: 0xffd0a0, css: "#ffd0a0", n: "Physical" },
  fire: { c: 0xff7a2e, css: "#ff8f4d", n: "Fire" },
  ice: { c: 0x7fd8ff, css: "#7fd8ff", n: "Ice" },
  bolt: { c: 0xffe066, css: "#ffe066", n: "Thunder" },
  holy: { c: 0xfff3c4, css: "#fff3c4", n: "Light" },
  dark: { c: 0xb07aff, css: "#b07aff", n: "Dark" },
  poison: { c: 0x8ef08e, css: "#8ef08e", n: "Poison" },
};
const STATUS = {
  poison: { pill: "PSN", css: "#8ef08e" },
  stun: { pill: "STUN", css: "#ffe066" },
  guard: { pill: "DEF+", css: "#9bd0ff" },
  fury: { pill: "ATK+", css: "#ff9a6b" },
  regen: { pill: "REG", css: "#9bffc6" },
};

/* ============================================================
   7. View records — the engine's units stay pure data
   ============================================================ */
let ST = null; /* engine state */
let state = "title"; /* title | battle | between | over */
let seedUsed = 0;
const V = new Map(); /* uid -> {model, mesh, home, hit, ring, busy, …} */
const vw = (u) => V.get(typeof u === "string" ? u : u.uid);
const U = (uid) => ST.units.find((x) => x.uid === uid);
const cssOf = (u) => VIS[u.key].css;

const HERO_SLOTS = [
  [-3.5, -3.4],
  [-4.9, -1.25],
  [-4.9, 1.25],
  [-3.5, 3.4],
];
function foeSlots(n) {
  if (n === 1) return [[4.9, 0]];
  if (n === 2)
    return [
      [4.6, -1.9],
      [4.6, 1.9],
    ];
  if (n === 3)
    return [
      [4.2, -2.9],
      [5.6, 0],
      [4.2, 2.9],
    ];
  return [
    [4.2, -3.0],
    [5.6, -1.0],
    [5.6, 1.0],
    [4.2, 3.0],
  ];
}
function spawnUnit(u, x, z) {
  const m = VIS[u.key].model();
  m.group.position.set(x, 0, z);
  m.group.rotation.y = u.side === "hero" ? Math.PI / 2 : -Math.PI / 2;
  m.group.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  scene.add(m.group);
  const hb = new THREE.Mesh(new THREE.BoxGeometry(2.2, m.h, 2.2), new THREE.MeshBasicMaterial({ visible: false }));
  hb.position.set(x, m.h / 2, z);
  hb.userData.uid = u.uid;
  scene.add(hb);
  const sr = new THREE.Mesh(
    new THREE.TorusGeometry(1.05, 0.07, 8, 40),
    new THREE.MeshBasicMaterial({ color: 0xe8c167, transparent: true, opacity: 0 }),
  );
  sr.rotation.x = Math.PI / 2;
  sr.position.set(x, 0.1, z);
  scene.add(sr);
  const rec = {
    uid: u.uid,
    side: u.side,
    css: cssOf(u),
    model: m,
    mesh: m.group,
    home: new THREE.Vector3(x, 0, z),
    hit: hb,
    ring: sr,
    busy: false,
    card: null,
    mid: () => new THREE.Vector3(x, m.h * 0.55, z),
    top: () => new THREE.Vector3(x, m.h + 0.4, z),
  };
  V.set(u.uid, rec);
  return rec;
}
function despawn(uid) {
  const r = vw(uid);
  if (!r) return;
  scene.remove(r.mesh);
  scene.remove(r.hit);
  scene.remove(r.ring);
  V.delete(uid);
}

/* ============================================================
   8. HUD
   ============================================================ */
const elParty = $("#party"),
  elFoes = $("#floaters"),
  elLog = $("#log"),
  elTO = $("#turnOrder"),
  elCmdList = $("#cmdList"),
  elCmdTitle = $("#cmdTitle"),
  elHint = $("#cmdHint"),
  elDesc = $("#cmdDesc"),
  elWave = $("#waveInfo");
const bars = {};

function logMsg(t) {
  const d = document.createElement("div");
  d.innerHTML = t;
  elLog.appendChild(d);
  while (elLog.children.length > 5) elLog.removeChild(elLog.firstChild);
  setTimeout(() => {
    d.style.transition = "opacity .6s";
    d.style.opacity = 0;
    setTimeout(() => d.remove(), 700);
  }, 4200);
}
function floatText(pos, txt, css, size = 22) {
  const p = pos.clone().project(camera);
  const d = document.createElement("div");
  d.className = "float";
  d.textContent = txt;
  d.style.left = (p.x * 0.5 + 0.5) * innerWidth + "px";
  d.style.top = (-p.y * 0.5 + 0.5) * innerHeight + "px";
  d.style.color = css;
  d.style.fontSize = size + "px";
  elFoes.appendChild(d);
  setTimeout(() => d.remove(), 1150);
}
function buildPartyCards() {
  elParty.innerHTML = "";
  ST.heroes.forEach((h) => {
    const c = document.createElement("div");
    c.className = "pcard";
    c.dataset.uid = h.uid;
    c.innerHTML = `<div class="hd"><span class="nm" style="color:${cssOf(h)}">${h.name}</span>
      <span class="lv">LV <b class="lvv">1</b></span></div>
      <div class="row"><span>HP</span><div class="track" style="flex:1"><i class="hp"></i></div><b class="hpv"></b></div>
      <div class="row"><span>MP</span><div class="track" style="flex:1"><i class="mp"></i></div><b class="mpv"></b></div>
      <div class="st" style="display:flex;gap:3px;margin-top:5px;min-height:14px"></div>`;
    c.addEventListener("click", () => onUnitClick(h.uid));
    elParty.appendChild(c);
    vw(h.uid).card = c;
  });
  syncParty();
}
function syncParty() {
  if (!ST) return;
  ST.heroes.forEach((h) => {
    const r = vw(h.uid);
    const c = r && r.card;
    if (!c) return;
    c.querySelector(".hp").style.width = (h.hp / h.maxHp) * 100 + "%";
    c.querySelector(".mp").style.width = (h.mp / h.maxMp) * 100 + "%";
    c.querySelector(".hpv").textContent = h.hp + "/" + h.maxHp;
    c.querySelector(".mpv").textContent = h.mp + "/" + h.maxMp;
    c.querySelector(".lvv").textContent = h.lvl;
    c.classList.toggle("dead", !h.alive);
    c.querySelector(".st").innerHTML = h.st
      .map(
        (s) =>
          `<span class="pill" style="color:${STATUS[s.k].css};border-color:${STATUS[s.k].css}66">${STATUS[s.k].pill}</span>`,
      )
      .join("");
  });
}
function buildFoeBars() {
  Object.values(bars).forEach((b) => b.remove());
  for (const k in bars) delete bars[k];
  ST.foes.forEach((f) => {
    const d = document.createElement("div");
    d.className = "ebar";
    d.dataset.uid = f.uid;
    d.innerHTML = `<div class="nm">${f.name} <i>LV${f.lvl}</i></div>
      <div class="track"><i></i></div><div class="st"></div>`;
    d.style.pointerEvents = "auto";
    d.style.cursor = "pointer";
    d.addEventListener("click", () => onUnitClick(f.uid));
    elFoes.appendChild(d);
    bars[f.uid] = d;
  });
}
function syncFoeBars() {
  if (!ST) return;
  ST.foes.forEach((f) => {
    const d = bars[f.uid],
      r = vw(f.uid);
    if (!d || !r) return;
    if (!f.alive) {
      d.style.opacity = 0;
      d.style.pointerEvents = "none";
      return;
    }
    const p = r.top().project(camera);
    d.style.left = (p.x * 0.5 + 0.5) * innerWidth + "px";
    d.style.top = (-p.y * 0.5 + 0.5) * innerHeight + "px";
    d.style.opacity = p.z < 1 ? 1 : 0;
    d.querySelector(".track > i").style.width = (f.hp / f.maxHp) * 100 + "%";
    const w =
      f.revealed && f.weak.length
        ? `<span class="pill" style="color:${EL[f.weak[0]].css};border-color:${EL[f.weak[0]].css}66">WEAK ${EL[f.weak[0]].n}</span>`
        : "";
    d.querySelector(".st").innerHTML =
      w +
      f.st
        .map(
          (s) =>
            `<span class="pill" style="color:${STATUS[s.k].css};border-color:${STATUS[s.k].css}66">${STATUS[s.k].pill}</span>`,
        )
        .join("");
  });
}
function syncTurnOrder() {
  if (!ST) return;
  elTO.innerHTML = "";
  E.predict(ST, 7).forEach((u, i) => {
    const c = document.createElement("div");
    c.className = "chip" + (i === 0 ? " now" : "");
    c.innerHTML =
      `<span class="dot" style="background:${cssOf(u)}">${u.short[0]}</span>` +
      (i === 0 ? `<b style="color:#efe9df;font-weight:600">${u.short}</b>` : u.short);
    elTO.appendChild(c);
  });
}
function syncWaveInfo() {
  const w = E.WAVES[ST.waveIdx];
  elWave.innerHTML =
    `WAVE <b>${ST.waveIdx + 1} / ${E.WAVES.length}</b>` +
    `<span style="display:block;font-size:10px;color:#9a94a8;letter-spacing:.08em;margin-top:2px">${w.name.toUpperCase()}</span>`;
}

/* ============================================================
   9. Command menu / targeting — builds engine commands
   ============================================================ */
let ctx = null;
function setHint(t) {
  elHint.innerHTML = t;
}
function setDesc(t) {
  elDesc.textContent = t || "";
}
function clearRings() {
  V.forEach((r) => {
    if (r.ring) r.ring.material.opacity = 0;
    if (r.card) r.card.classList.remove("sel");
  });
  Object.values(bars).forEach((b) => b.classList.remove("sel"));
}
function askCommand(actor) {
  return new Promise((res) => {
    ctx = { actor, res, mode: "root", action: null, targets: [], tIdx: 0 };
    V.forEach((r) => {
      if (r.card) r.card.classList.toggle("act", r.uid === actor.uid);
    });
    drawMenu();
  });
}
function drawMenu() {
  if (!ctx) return;
  const a = ctx.actor;
  elCmdList.innerHTML = "";
  clearRings();
  setDesc("");
  const mk = (label, right, on, off, desc) => {
    const d = document.createElement("div");
    d.className = "ci" + (off ? " off" : "");
    d.innerHTML =
      `<span class="lb"><span class="kbd">${elCmdList.children.length + 1}</span>${label}</span>` +
      (right ? `<small>${right}</small>` : "");
    if (!off) {
      d.onclick = on;
      d.onmouseenter = () => setDesc(desc || "");
    }
    elCmdList.appendChild(d);
    return d;
  };
  if (ctx.mode === "root") {
    elCmdTitle.textContent = `${a.name} — ${a.cls}`;
    mk(
      "Attack",
      "",
      () => beginTarget({ a: "atk" }, "enemy", "Attack"),
      false,
      "A basic weapon strike. Costs no mana.",
    );
    mk(
      "Skills",
      a.mp + " MP",
      () => {
        ctx.mode = "skill";
        drawMenu();
      },
      false,
      "Spend mana on a special action.",
    );
    mk(
      "Items",
      ST.inventory.reduce((s, i) => s + i.count, 0) + " left",
      () => {
        ctx.mode = "item";
        drawMenu();
      },
      ST.inventory.every((i) => i.count <= 0),
      "Use a shared party item.",
    );
    mk("Defend", "", () => send({ a: "def" }), false, "Halve damage until your next turn and recover mana.");
    setHint("<b>1–4</b> choose &nbsp; <b>Enter</b> confirm &nbsp; drag to orbit");
  } else if (ctx.mode === "skill") {
    elCmdTitle.textContent = "Skills";
    a.skills.forEach((sk) => {
      mk(
        sk.name,
        sk.mp + " MP",
        () => beginTarget({ a: "skill", s: sk.id }, sk.target, sk.name),
        sk.mp > a.mp,
        sk.desc,
      );
    });
    mk(
      "Back",
      "",
      () => {
        ctx.mode = "root";
        drawMenu();
      },
      false,
      "",
    );
    setHint("<b>Esc</b> back");
  } else if (ctx.mode === "item") {
    elCmdTitle.textContent = "Items";
    ST.inventory.forEach((it) => {
      const spec = E.ITEMS.find((x) => x.id === it.id);
      mk(
        spec.name,
        "×" + it.count,
        () => beginTarget({ a: "item", i: it.id }, spec.target, spec.name),
        it.count <= 0,
        spec.desc,
      );
    });
    mk(
      "Back",
      "",
      () => {
        ctx.mode = "root";
        drawMenu();
      },
      false,
      "",
    );
    setHint("<b>Esc</b> back");
  } else if (ctx.mode === "target") {
    elCmdTitle.textContent = "Choose target";
    elCmdList.innerHTML = "";
    ctx.targets.forEach((u, i) => {
      const d = document.createElement("div");
      d.className = "ci" + (i === ctx.tIdx ? " hi" : "");
      d.innerHTML =
        `<span class="lb"><span class="kbd">${i + 1}</span>${u.name}</span>` + `<small>${u.hp}/${u.maxHp} HP</small>`;
      d.onclick = () => {
        ctx.tIdx = i;
        confirmTarget();
      };
      d.onmouseenter = () => {
        ctx.tIdx = i;
        highlightTarget();
      };
      elCmdList.appendChild(d);
    });
    const b = document.createElement("div");
    b.className = "ci";
    b.innerHTML = '<span class="lb"><span class="kbd">Esc</span>Back</span>';
    b.onclick = () => {
      ctx.mode = ctx.back;
      drawMenu();
    };
    elCmdList.appendChild(b);
    setDesc(ctx.label || "");
    setHint("<b>← →</b> switch target &nbsp; <b>Enter</b> confirm &nbsp; or click in the arena");
    highlightTarget();
  }
}
function beginTarget(cmd, kind, label) {
  sfx("select");
  const pool = E.targetPool(ST, ctx.actor, kind);
  if (kind === "enemies" || kind === "allies" || kind === "self") {
    send(cmd);
    return;
  }
  if (pool.length === 1) {
    send({ ...cmd, t: pool[0].uid });
    return;
  }
  ctx.action = cmd;
  ctx.targets = pool;
  ctx.label = label;
  ctx.back = cmd.a === "atk" ? "root" : cmd.a === "item" ? "item" : "skill";
  let i = pool.findIndex((u) => u.alive && (kind !== "ally" || u.hp < u.maxHp));
  ctx.tIdx = i < 0 ? 0 : i;
  ctx.mode = "target";
  drawMenu();
}
function highlightTarget() {
  clearRings();
  const u = ctx.targets[ctx.tIdx];
  if (!u) return;
  const r = vw(u.uid);
  if (r) {
    if (r.ring) r.ring.material.opacity = 0.95;
    if (r.card) r.card.classList.add("sel");
  }
  if (bars[u.uid]) bars[u.uid].classList.add("sel");
  [...elCmdList.children].forEach((c, i) => c.classList.toggle("hi", i === ctx.tIdx));
}
function confirmTarget() {
  const u = ctx.targets[ctx.tIdx];
  if (!u) return;
  send({ ...ctx.action, t: u.uid });
}
function send(cmd) {
  const r = ctx.res;
  ctx = null;
  clearRings();
  elCmdList.innerHTML = "";
  setDesc("");
  elCmdTitle.textContent = "…";
  setHint("Resolving…");
  V.forEach((v) => {
    if (v.card) v.card.classList.remove("act");
  });
  sfx("select");
  r(cmd);
}
function onUnitClick(uid) {
  if (!ctx) return;
  if (ctx.mode === "target") {
    const i = ctx.targets.findIndex((u) => u.uid === uid);
    if (i >= 0) {
      ctx.tIdx = i;
      confirmTarget();
    }
    return;
  }
  if (ctx.mode === "root") {
    const f = ST.foes.find((x) => x.uid === uid && x.alive);
    if (f) send({ a: "atk", t: f.uid });
  }
}
addEventListener("keydown", (e) => {
  if (state === "title" && e.key === "Enter") {
    $("#bStart").click();
    return;
  }
  if (!ctx) return;
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= 9) {
    const el = elCmdList.children[n - 1];
    if (el && !el.classList.contains("off")) el.click();
    return;
  }
  if (e.key === "Escape") {
    if (ctx.mode === "root") return;
    ctx.mode = ctx.mode === "target" ? ctx.back : "root";
    drawMenu();
    return;
  }
  if (ctx.mode === "target") {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      ctx.tIdx = (ctx.tIdx + 1) % ctx.targets.length;
      highlightTarget();
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      ctx.tIdx = (ctx.tIdx - 1 + ctx.targets.length) % ctx.targets.length;
      highlightTarget();
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      confirmTarget();
    }
  } else if (e.key === "Enter") {
    const el = elCmdList.children[0];
    if (el) el.click();
  }
});

/* ============================================================
   10. Animation primitives
   ============================================================ */
function flashUnit(r, color = 0xffffff) {
  if (!r) return;
  r.model.mats.forEach((m) => {
    if (m._oe === undefined) {
      m._oe = m.emissive.getHex();
      m._oi = m.emissiveIntensity;
    }
    m.emissive.setHex(color);
    m.emissiveIntensity = 1.5;
  });
  setTimeout(
    () =>
      r.model.mats.forEach((m) => {
        if (m._oe !== undefined) {
          m.emissive.setHex(m._oe);
          m.emissiveIntensity = m._oi;
        }
      }),
    150,
  );
}
function castPoint(r) {
  const w = r.model.parts.wep;
  if (w && w.userData.orb) {
    const v = new THREE.Vector3();
    w.userData.orb.getWorldPosition(v);
    return v;
  }
  return r
    .mid()
    .clone()
    .add(new THREE.Vector3(r.side === "hero" ? 1 : -1, 0.4, 0));
}
async function animMelee(src, tgt, onImpact) {
  src.busy = true;
  const reach = 2.2 + (src.model.h > 3 ? 1.35 : 0) + (tgt.model.h > 3 ? 0.6 : 0);
  const back = src.side === "hero" ? -reach : reach;
  const start = src.home.clone();
  const dest = new THREE.Vector3(tgt.home.x + back, 0, tgt.home.z * 0.7);
  await tween(0.25, (k) => {
    src.mesh.position.set(
      start.x + (dest.x - start.x) * easeOut(k),
      Math.sin(k * Math.PI) * 0.4,
      start.z + (dest.z - start.z) * easeOut(k),
    );
  });
  const arm = src.model.parts.armR;
  await tween(0.09, (k) => {
    arm.rotation.x = -2.5 * k;
  });
  if (onImpact) await onImpact();
  await tween(0.15, (k) => {
    arm.rotation.x = -2.5 * (1 - k);
  });
  await tween(0.32, (k) => {
    src.mesh.position.set(
      dest.x + (start.x - dest.x) * easeInOut(k),
      Math.sin(k * Math.PI) * 0.22,
      dest.z + (start.z - dest.z) * easeInOut(k),
    );
  });
  src.mesh.position.copy(start);
  arm.rotation.x = 0;
  src.busy = false;
}
async function animCastUp(src, color) {
  src.busy = true;
  const arm = src.model.parts.armR;
  await tween(0.3, (k) => {
    arm.rotation.x = -2.3 * easeOut(k);
    src.mesh.position.y = easeOut(k) * 0.22;
  });
  const cp = castPoint(src);
  burst(cp, color, 16, { spd: 1.6, up: 2.4, life: 0.6, size: 0.8, g: 1.5 });
  ring(cp.clone().setY(0.12), color, 0.3, 2.4, 0.5);
  sfx("magic");
  await wait(140);
  return arm;
}
async function animCastDown(src) {
  const arm = src.model.parts.armR;
  await tween(0.28, (k) => {
    arm.rotation.x = -2.3 * (1 - easeInOut(k));
    src.mesh.position.y = 0.22 * (1 - k);
  });
  arm.rotation.x = 0;
  src.mesh.position.copy(src.home);
  src.busy = false;
}
async function animDeath(uid) {
  const r = vw(uid),
    u = U(uid);
  if (!r) return;
  sfx("death");
  r.busy = true;
  burst(r.mid(), 0x8a7aa0, 26, { spd: 4, up: 4.5, life: 1, size: 1.1 });
  const y0 = r.mesh.position.y;
  await tween(0.7, (k) => {
    r.mesh.rotation.z = (r.side === "hero" ? 1 : -1) * easeIn(k) * 1.5;
    r.mesh.position.y = y0 - easeIn(k) * 1.3;
    r.model.mats.forEach((m) => {
      m.transparent = true;
      m.opacity = 1 - k * 0.92;
    });
  });
  r.mesh.visible = false;
  r.ring.material.opacity = 0;
  r.hit.visible = false;
  r.busy = false;
  logMsg(`<b style="color:${r.css}">${u ? u.name : ""}</b> is defeated.`);
  syncParty();
}
function animRevive(uid) {
  const r = vw(uid);
  if (!r) return;
  r.mesh.visible = true;
  r.mesh.rotation.z = 0;
  r.mesh.position.copy(r.home);
  r.model.mats.forEach((m) => {
    m.opacity = 1;
  });
  r.hit.visible = true;
  burst(r.mid(), 0xfff3c4, 20, { spd: 1.4, up: 4, life: 0.9, size: 0.9, g: -1 });
  ring(r.home.clone().setY(0.12), 0xfff3c4, 0.4, 2.4, 0.6);
}

/* ============================================================
   11. Event animation — the engine decided, this just performs it
   ============================================================ */
function showHit(h, el) {
  const r = vw(h.tgt);
  if (!r) return;
  const c = EL[el || "phys"];
  flashUnit(r, h.mult > 1 ? 0xffffff : 0xff6b57);
  burst(r.mid(), c.c, h.crit ? 22 : 13, { spd: 3.4, up: 3.4, life: 0.6, size: h.crit ? 1.2 : 0.9 });
  floatText(r.top(), (h.crit ? "CRIT " : "") + h.amount, h.crit ? "#ffd166" : "#ff8a74", h.crit ? 30 : 23);
  if (h.mult > 1) {
    floatText(
      r
        .top()
        .clone()
        .add(new THREE.Vector3(0, 0.55, 0)),
      "WEAK!",
      c.css,
      16,
    );
    ring(r.mid(), c.c, 0.3, 2.2, 0.45);
  } else if (h.mult < 1) {
    floatText(
      r
        .top()
        .clone()
        .add(new THREE.Vector3(0, 0.55, 0)),
      "RESIST",
      "#9a94a8",
      14,
    );
  }
  if (h.status) floatText(r.top(), STATUS[h.status.k].pill, STATUS[h.status.k].css, 16);
  shakeCam(h.crit ? 0.5 : 0.26);
  sfx(h.crit ? "crit" : "hit");
  if (h.crit) flashScreen(0.14, 180);
}
async function resolveHits(hits, el) {
  for (let i = 0; i < hits.length; i++) {
    if (i > 0) await wait(170);
    showHit(hits[i], el);
    syncParty();
    if (hits[i].dead) {
      await wait(150);
      await animDeath(hits[i].tgt);
    }
  }
}
async function animAction(e) {
  const u = U(e.u),
    src = vw(e.u);
  const col = EL[e.el || "phys"].c;
  const label = e.skill === "atk" ? "attacks" : `uses <b style="color:${EL[e.el || "phys"].css}">${e.name}</b>`;
  logMsg(`<b style="color:${src ? src.css : "#fff"}">${u.name}</b> ${label}.`);

  if (e.kind === "defend") {
    ring(src.home.clone().setY(0.12), 0x9bd0ff, 0.4, 1.7, 0.5);
    burst(src.mid(), 0x9bd0ff, 10, { spd: 0.8, up: 2, life: 0.6, size: 0.7, g: 0 });
    if (e.mpGain) floatText(src.top(), "+" + e.mpGain + " MP", "#8fd0ff", 18);
    sfx("select");
    syncParty();
    await wait(420);
    return;
  }
  if (e.kind === "item") {
    src.busy = true;
    const arm = src.model.parts.armR;
    await tween(0.22, (k) => {
      arm.rotation.x = -2.1 * easeOut(k);
    });
    if (e.revived) animRevive(e.heals[0] ? e.heals[0].tgt : e.u);
    for (const h of e.heals) {
      const r = vw(h.tgt);
      floatText(r.top(), "+" + h.amount, "#9bffc6", 24);
      burst(r.mid(), 0x9bffc6, 14, { spd: 1, up: 4, life: 0.8, size: 0.8, g: -1 });
      ring(r.home.clone().setY(0.12), 0x9bffc6, 0.3, 1.8, 0.45);
    }
    if (e.mp) {
      const r = vw(e.mp.tgt);
      floatText(r.top(), "+" + e.mp.amount + " MP", "#8fd0ff", 22);
      burst(r.mid(), 0x6fb6ff, 14, { spd: 1, up: 4, life: 0.8, size: 0.8, g: -1 });
    }
    sfx(e.item === "ether" ? "magic" : "heal");
    await tween(0.22, (k) => {
      arm.rotation.x = -2.1 * (1 - k);
    });
    arm.rotation.x = 0;
    src.busy = false;
    syncParty();
    await wait(260);
    return;
  }
  if (e.kind === "buff") {
    const c = e.statuses[0] && e.statuses[0].k === "guard" ? 0x9bd0ff : 0xff9a6b;
    await animCastUp(src, c);
    for (const s of e.statuses) {
      const r = vw(s.tgt);
      if (!r) continue;
      ring(r.home.clone().setY(0.12), c, 0.4, 2.0, 0.55);
      burst(r.mid(), c, 14, { spd: 1, up: 4, life: 0.8, size: 0.8, g: -1.2 });
      floatText(r.top(), STATUS[s.k].pill, STATUS[s.k].css, 18);
    }
    sfx("heal");
    syncParty();
    await animCastDown(src);
    await wait(220);
    return;
  }
  if (e.kind === "heal") {
    await animCastUp(src, 0x9bffc6);
    for (const h of e.heals) {
      const r = vw(h.tgt);
      if (!r) continue;
      floatText(r.top(), "+" + h.amount, "#9bffc6", 24);
      burst(r.mid(), 0x9bffc6, 16, { spd: 1.2, up: 4.2, life: 0.8, size: 0.8, g: -1.5 });
      ring(r.home.clone().setY(0.12), 0x9bffc6, 0.4, 2.0, 0.55);
      flashUnit(r, 0x9bffc6);
      sfx("heal");
      syncParty();
      await wait(140);
    }
    for (const s of e.statuses) {
      const r = vw(s.tgt);
      if (r) floatText(r.top(), STATUS[s.k].pill, STATUS[s.k].css, 16);
    }
    syncParty();
    await animCastDown(src);
    await wait(200);
    return;
  }
  if (e.kind === "mag") {
    await animCastUp(src, col);
    const from = castPoint(src);
    sfx(e.el === "fire" ? "fire" : e.el === "ice" ? "ice" : e.el === "bolt" ? "bolt" : "magic");
    if (e.aoe) {
      flashScreen(0.16, 260);
      const tg = [...new Set(e.hits.map((h) => h.tgt))];
      await Promise.all(
        tg.map(async (uid, i) => {
          const r = vw(uid);
          if (!r) return;
          await wait(i * 70);
          await projectile(from, r.mid(), col, { dur: 0.34, arc: 2.2, r: 0.26 });
          burst(r.mid(), col, 18, { spd: 3, up: 3, life: 0.6, size: 1 });
          ring(r.mid(), col, 0.3, 2.0, 0.4);
        }),
      );
      shakeCam(0.45);
      await resolveHits(e.hits, e.el);
    } else {
      const r = vw(e.hits[0] ? e.hits[0].tgt : null);
      if (r) {
        await projectile(from, r.mid(), col, { dur: 0.4, arc: 1.8, r: 0.34 });
        burst(r.mid(), col, 22, { spd: 3.4, up: 3.4, life: 0.7, size: 1.1 });
        ring(r.mid(), col, 0.3, 2.4, 0.45);
      }
      await resolveHits(e.hits, e.el);
    }
    await animCastDown(src);
    await wait(200);
    return;
  }
  /* physical */
  if (e.aoe) {
    src.busy = true;
    const arm = src.model.parts.armR;
    await tween(0.3, (k) => {
      arm.rotation.x = -2.4 * easeOut(k);
      src.mesh.position.y = easeOut(k) * 0.5;
    });
    await tween(0.12, (k) => {
      arm.rotation.x = -2.4 * (1 - k);
      src.mesh.position.y = 0.5 * (1 - k);
    });
    ring(src.home.clone().setY(0.12), 0xffd0a0, 0.5, 10, 0.6, 0.16);
    shakeCam(0.75);
    flashScreen(0.12, 240);
    sfx("crit");
    await resolveHits(e.hits, e.el);
    arm.rotation.x = 0;
    src.mesh.position.copy(src.home);
    src.busy = false;
    await wait(240);
    return;
  }
  const first = e.hits[0];
  const tgtRec = first ? vw(first.tgt) : null;
  if (!tgtRec) {
    await wait(200);
    return;
  }
  if (e.el === "dark") {
    src.busy = true;
    burst(src.mid(), 0x6b4b9a, 18, { spd: 2, up: 3, life: 0.5 });
    src.mesh.visible = false;
    await wait(130);
    const behind = new THREE.Vector3(tgtRec.home.x + (src.side === "hero" ? 2.2 : -2.2), 0, tgtRec.home.z);
    src.mesh.position.copy(behind);
    src.mesh.rotation.y = src.side === "hero" ? -Math.PI / 2 : Math.PI / 2;
    src.mesh.visible = true;
    burst(src.mid(), 0xb07aff, 18, { spd: 2, up: 3, life: 0.5 });
    const arm = src.model.parts.armR;
    await tween(0.12, (k) => {
      arm.rotation.x = -2.5 * k;
    });
    await resolveHits(e.hits, e.el);
    await tween(0.14, (k) => {
      arm.rotation.x = -2.5 * (1 - k);
    });
    for (const s of e.statuses) {
      const r = vw(s.tgt);
      if (r) floatText(r.top(), STATUS[s.k].pill, STATUS[s.k].css, 18);
    }
    await wait(180);
    burst(src.mid(), 0x6b4b9a, 14, { spd: 2, up: 3, life: 0.4 });
    src.mesh.visible = false;
    await wait(120);
    src.mesh.position.copy(src.home);
    src.mesh.rotation.y = src.side === "hero" ? Math.PI / 2 : -Math.PI / 2;
    src.mesh.visible = true;
    arm.rotation.x = 0;
    src.busy = false;
    syncParty();
    await wait(160);
    return;
  }
  await animMelee(src, tgtRec, async () => {
    await resolveHits(e.hits, e.el);
    for (const s of e.statuses) {
      const r = vw(s.tgt);
      if (r) floatText(r.top(), STATUS[s.k].pill, STATUS[s.k].css, 18);
    }
  });
  await wait(180);
}
async function animWaveStart(e) {
  for (const uid of [...V.keys()]) if (uid.startsWith("w")) despawn(uid);
  const slots = foeSlots(e.foes.length);
  e.foes.forEach((f, j) => {
    const u = U(f.uid);
    const r = spawnUnit(u, slots[j][0], slots[j][1]);
    r.busy = true;
    r.mesh.position.y = 14;
  });
  buildFoeBars();
  syncWaveInfo();
  syncParty();
  syncTurnOrder();
  logMsg(`<b style="color:#e8c167">Wave ${e.idx + 1} — ${e.name}</b>`);
  emberLight.intensity = e.foes.some((f) => f.boss) ? 2.4 : 0;
  await Promise.all(
    e.foes.map(async (f, j) => {
      const r = vw(f.uid);
      await wait(j * 130);
      await tween(0.46, (k) => {
        r.mesh.position.y = 14 * (1 - easeIn(k));
      });
      r.mesh.position.copy(r.home);
      r.busy = false;
      burst(r.home.clone().setY(0.25), 0xffd0a0, 18, { spd: 3.4, up: 2, life: 0.6 });
      ring(r.home.clone().setY(0.12), 0xe8c167, 0.3, 2.6, 0.5);
      shakeCam(f.boss ? 0.9 : 0.35);
      sfx(f.boss ? "crit" : "hit");
      if (f.boss) flashScreen(0.3, 520);
    }),
  );
  await wait(380);
}
async function animTick(e) {
  const r = vw(e.u);
  if (!r) return;
  if (e.k === "poison") {
    floatText(r.top(), String(e.amount), "#8ef08e", 20);
    burst(r.mid(), 0x8ef08e, 10, { spd: 1.4, up: 2.4, life: 0.5, size: 0.7 });
    flashUnit(r, 0x8ef08e);
    sfx("hit");
    syncParty();
    if (e.dead) {
      await wait(150);
      await animDeath(e.u);
      return;
    }
    await wait(300);
  } else {
    floatText(r.top(), "+" + e.amount, "#9bffc6", 20);
    burst(r.mid(), 0x9bffc6, 8, { spd: 0.8, up: 3, life: 0.6, size: 0.6, g: -1 });
    syncParty();
    await wait(240);
  }
}
async function playEvents(evts) {
  for (const e of evts) {
    if (e.t === "wave_start") await animWaveStart(e);
    else if (e.t === "turn") {
      syncTurnOrder();
      const r = vw(e.u),
        u = U(e.u);
      if (r && u.side === "foe" && r.ring) {
        r.ring.material.color.setHex(0xff6b57);
        tween(0.5, (k) => {
          r.ring.material.opacity = 0.8 * (1 - k);
        }).then(() => {
          if (r.ring) r.ring.material.color.setHex(0xe8c167);
        });
        elCmdTitle.textContent = "Enemy turn";
        setHint(`<b style="color:${r.css}">${u.name}</b> is moving…`);
        await wait(420);
      }
      V.forEach((v) => {
        if (v.card) v.card.classList.toggle("act", v.uid === e.u);
      });
    } else if (e.t === "tick") await animTick(e);
    else if (e.t === "stunned") {
      const r = vw(e.u),
        u = U(e.u);
      if (r) {
        floatText(r.top(), "STUNNED", "#ffe066", 19);
        logMsg(`<b style="color:${r.css}">${u.name}</b> is stunned and loses the turn.`);
      }
      await wait(650);
    } else if (e.t === "action") await animAction(e);
    else if (e.t === "map_init" || e.t === "map_enter") {
      mapMsg = e.t === "map_init" ? "The ring road out of Valgrind. Something stirs in every hollow." : mapMsg;
      if (e.t === "map_enter") {
        mapMsg = "";
        showMap();
      }
    } else if (e.t === "move") {
      mapMsg = "";
      renderMap();
    } else if (e.t === "chest") {
      mapMsg = CHEST_MSG[e.kind] || "";
      sfx("lvl");
      syncParty();
      renderMap();
    } else if (e.t === "gate") {
      if (!e.open) {
        mapMsg = `The gate holds fast. <b>${e.left}</b> more ${e.left === 1 ? "band" : "bands"} still roam the ring.`;
        renderMap();
      } else {
        mapMsg = "";
        renderMap();
      }
    } else if (e.t === "quiet") {
      mapMsg = e.cleared
        ? "Nothing roams the ring now. Only the gate is left."
        : e.steps > 5
          ? "The ash hangs still. Something is close."
          : "";
      renderMap();
    } else if (e.t === "encounter") {
      show(null);
      flashScreen(0.3, 460);
      sfx("crit");
      state = "battle";
    } else if (e.t === "wave_clear") await showWaveScreen(e);
    else if (e.t === "run_end") await showEndScreen(e);
  }
  syncParty();
  syncTurnOrder();
}

/* ============================================================
   11b. The ring road — a view of engine state, nothing more
   ============================================================ */
let mapMsg = "";
const CHEST_MSG = {
  potion: "A sealed coffer under the ash — <b>Potion ×2</b>.",
  ether: "Blue glass, still warm to the touch — <b>Ether ×1</b>.",
  elixir: "A sliver of caught light — <b>Elixir ×1</b>.",
  spring: "A cold spring runs under the stone. The party drinks and is made whole.",
};
function renderMap() {
  const m = ST && ST.map;
  if (!m) return;
  const g = $("#mapGrid");
  g.style.setProperty("--mw", E.MAP_W);
  const last = E.WAVES.length - 1;
  let h = "";
  for (let y = 0; y < E.MAP_H; y++)
    for (let x = 0; x < E.MAP_W; x++) {
      const cls = ["mtile"];
      cls.push(m.t[y][x] === 1 ? "wall" : "path");
      const ch = m.chests.find((c) => c.x === x && c.y === y);
      if (ch) {
        cls.push("chest");
        if (ch.open) cls.push("open");
      }
      if (x === m.gx && y === m.gy) {
        cls.push("gate");
        if (ST.pendingWave < last) cls.push("locked");
      }
      h +=
        `<div class="${cls.join(" ")}" data-x="${x}" data-y="${y}">` +
        (x === m.px && y === m.py ? '<i class="you"></i>' : "") +
        "</div>";
    }
  g.innerHTML = h;
  $("#mapMsg").innerHTML = mapMsg || "";
  $("#mapStat").innerHTML =
    `COFFERS <b style="color:#efe9df">${m.chests.filter((c) => c.open).length} / ${m.chests.length}</b>`;
  $("#mapProg").innerHTML = `RING CLEARED <b style="color:#efe9df">${Math.min(ST.pendingWave, last)} / ${last}</b>`;
}
function showMap() {
  state = "map";
  elCmdTitle.textContent = "—";
  setHint("Walking the ring road");
  show("#mapScreen");
  renderMap();
}
const DIRV = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };
function dirOf(dx, dy) {
  for (const d in DIRV) if (DIRV[d][0] === dx && DIRV[d][1] === dy) return d;
  return null;
}
function tryMove(dx, dy) {
  if (state !== "map" || pumping || !ST || ST.over) return false;
  const d = dirOf(Math.sign(dx), Math.sign(dy));
  if (!d || !E.canMove(ST, DIRV[d][0], DIRV[d][1])) return false;
  sfx("move");
  pump(E.submit(ST, { a: "move", d }));
  return true;
}
$("#mapGrid").addEventListener("click", (e) => {
  const d = e.target.closest(".mtile");
  if (!d || !ST || !ST.map) return;
  const dx = +d.dataset.x - ST.map.px,
    dy = +d.dataset.y - ST.map.py;
  if (!dx && !dy) return;
  if (Math.abs(dx) >= Math.abs(dy)) {
    if (!tryMove(Math.sign(dx), 0) && dy) tryMove(0, Math.sign(dy));
  } else {
    if (!tryMove(0, Math.sign(dy)) && dx) tryMove(Math.sign(dx), 0);
  }
});
$("#dpad").addEventListener("click", (e) => {
  const b = e.target.closest(".dbtn");
  if (!b) return;
  tryMove(+b.dataset.dx, +b.dataset.dy);
});
addEventListener("keydown", (e) => {
  if (state !== "map") return;
  const k = e.key.toLowerCase();
  const m = {
    w: [0, -1],
    s: [0, 1],
    a: [-1, 0],
    d: [1, 0],
    arrowup: [0, -1],
    arrowdown: [0, 1],
    arrowleft: [-1, 0],
    arrowright: [1, 0],
  }[k];
  if (!m) return;
  if (document.activeElement && document.activeElement.id === "seedIn") return;
  e.preventDefault();
  tryMove(m[0], m[1]);
});

/* ============================================================
   12. Screens
   ============================================================ */
function show(id) {
  document.querySelectorAll(".screen").forEach((s) => s.classList.add("hidden"));
  if (id) $(id).classList.remove("hidden");
}
function reportRows(xp) {
  return xp
    .map((r) => {
      const h = U(r.uid);
      return `<div class="lvrow">
      <span style="width:12px;height:12px;border-radius:50%;background:${cssOf(h)}"></span>
      <span class="nm" style="color:${cssOf(h)}">${h.name}</span>
      <span class="gain">+${r.gain} XP</span>
      ${
        r.ups
          ? `<span class="up">Level ${r.lvl}</span>`
          : `<span class="up" style="color:#6b6578">lv ${r.lvl} &nbsp;${r.xp}/${r.next}</span>`
      }
    </div>`;
    })
    .join("");
}
async function showWaveScreen(e) {
  await wait(500);
  (e.revived || []).forEach((uid) => animRevive(uid));
  syncParty();
  if (e.xp.some((r) => r.ups)) sfx("lvl");
  else sfx("win");
  $("#wsTitle").textContent = "Wave " + (e.idx + 1) + " Cleared";
  $("#wsSub").textContent = `${e.name} is broken. The party recovers and the gate grinds open.`;
  $("#wsList").innerHTML =
    reportRows(e.xp) +
    `<div class="lvrow"><span class="nm" style="color:#9a94a8">Party rested — items restocked</span>
     <span class="gain">${e.inventory.map((i) => E.ITEMS.find((x) => x.id === i.id).name + " ×" + i.count).join(" · ")}</span></div>`;
  state = "between";
  show("#waveScreen");
}
async function showEndScreen(e) {
  await wait(500);
  state = "over";
  $("#esTitle").textContent = e.won ? "VICTORY" : "DEFEAT";
  $("#esTitle").style.color = e.won ? "#e8c167" : "#ff6b57";
  $("#esSub").textContent = e.won
    ? "The Ashen Wyrm collapses into cinders and the gate falls silent. Your four heroes walk out of the ring."
    : `The party falls in wave ${e.wave + 1} — ${E.WAVES[e.wave].name}. The arena keeps its dead.`;
  $("#esList").innerHTML =
    ST.heroes
      .map(
        (h) => `<div class="lvrow">
      <span class="nm" style="color:${cssOf(h)}">${h.name}</span>
      <span class="gain">${h.alive ? "standing" : "fallen"}</span>
      <span class="up">lv ${h.lvl}</span></div>`,
      )
      .join("") +
    `<div class="lvrow"><span class="nm" style="color:#e8c167">Score</span>
      <span class="gain">${e.score}</span><span class="up">${e.turns} turns</span></div>`;
  $("#runMeta").textContent = `seed ${seedUsed} · ${ST.log.length} commands · engine ${E.ENGINE_VERSION}`;
  sfx(e.won ? "win" : "lose");
  show("#endScreen");
}

/* ============================================================
   13. Boot / input
   ============================================================ */
let pumping = false;
async function pump(events) {
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      await playEvents(events);
      if (ST.over || ST.phase === "wave_clear" || ST.phase === "map") return;
      state = "battle";
      const cmd = await askCommand(U(ST.awaiting.uid));
      events = E.submit(ST, cmd);
    }
  } finally {
    pumping = false;
  }
}
function initRun(seed) {
  [...V.keys()].forEach(despawn);
  seedUsed = seed >>> 0;
  ST = E.createRun(seedUsed);
  ST.heroes.forEach((h, i) => spawnUnit(h, HERO_SLOTS[i][0], HERO_SLOTS[i][1]));
  buildPartyCards();
  elLog.innerHTML = "";
  mapMsg = "The ring road out of Valgrind. Something stirs in every hollow.";
  E.drain(ST); /* map_init: the road is drawn when they take it */
  state = "story";
  show("#storyScreen");
}
function freshSeed() {
  const f = $("#seedIn") && $("#seedIn").value.trim();
  if (f && /^\d+$/.test(f)) return parseInt(f, 10) >>> 0 || 1;
  return (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0 || 1;
}
$("#roster").innerHTML = E.HEROES.map(
  (h) => `<div class="rcard">
  <div class="orb" style="background:${VIS[h.id].css};color:${VIS[h.id].css}"></div>
  <h4>${h.name}</h4><span>${h.cls}</span><p>${h.blurb}</p></div>`,
).join("");
$("#bStart").onclick = () => {
  sfx("select");
  initRun(freshSeed());
};
$("#bStory").onclick = () => {
  sfx("select");
  showMap();
};
$("#bNext").onclick = () => {
  sfx("select");
  pump(E.submit(ST, { a: "next" }));
};
$("#bRetry").onclick = () => {
  sfx("select");
  initRun(freshSeed());
};
$("#bSameSeed").onclick = () => {
  sfx("select");
  initRun(seedUsed);
};
$("#bCopyRun").onclick = async () => {
  const payload = JSON.stringify(E.exportRun(ST));
  try {
    await navigator.clipboard.writeText(payload);
    $("#bCopyRun").textContent = "Copied " + payload.length + " bytes";
  } catch {
    $("#bCopyRun").textContent = "Copy blocked — see console";
    console.log(payload);
  }
  setTimeout(() => {
    $("#bCopyRun").textContent = "Copy run JSON";
  }, 2600);
};
$("#bHelp").onclick = () => {
  show("#helpScreen");
};
$("#bCloseHelp").onclick = () => {
  if (state === "title") show("#titleScreen");
  else if (state === "story") show("#storyScreen");
  else if (state === "map") show("#mapScreen");
  else if (state === "between") show("#waveScreen");
  else if (state === "over") show("#endScreen");
  else show(null);
};
$("#bSound").onclick = () => {
  muted = !muted;
  $("#bSound").style.opacity = muted ? 0.4 : 1;
  $("#bSound").innerHTML = muted ? "&#9835;&#8260;" : "&#9834;";
  if (!muted) sfx("select");
};

const ray = new THREE.Raycaster(),
  ndc = new THREE.Vector2();
let dragging = false,
  lx = 0,
  ly = 0,
  moved = 0;
canvas.addEventListener("pointerdown", (e) => {
  dragging = true;
  lx = e.clientX;
  ly = e.clientY;
  moved = 0;
});
canvas.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  const dx = e.clientX - lx,
    dy = e.clientY - ly;
  lx = e.clientX;
  ly = e.clientY;
  moved += Math.abs(dx) + Math.abs(dy);
  camYaw -= dx * 0.005;
  camPitch = clamp(camPitch + dy * 0.004, 0.06, 0.78);
});
addEventListener("pointerup", (e) => {
  if (dragging && moved < 7 && e.target === canvas && ST) {
    ndc.set((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1));
    ray.setFromCamera(ndc, camera);
    const objs = ST.units.filter((u) => u.alive && vw(u.uid) && vw(u.uid).hit.visible).map((u) => vw(u.uid).hit);
    const hits = ray.intersectObjects(objs, false);
    if (hits.length) onUnitClick(hits[0].object.userData.uid);
  }
  dragging = false;
});
canvas.addEventListener(
  "wheel",
  (e) => {
    camDist = clamp(camDist + e.deltaY * 0.018, 12, 34);
  },
  { passive: true },
);

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  updateTweens(dt);
  updateParticles(dt);
  if (ST)
    for (const u of ST.units) {
      const r = vw(u.uid);
      if (!r) continue;
      if (u.alive && !r.busy && r.model.idle) r.model.idle(t);
      if (r.ring) r.ring.position.set(r.home.x, 0.1 + Math.sin(t * 3) * 0.02, r.home.z);
    }
  braziers.forEach((b, i) => {
    b.userData.fire.scale.setScalar(1 + Math.sin(t * 7 + i * 1.7) * 0.16);
  });
  if (!dragging && state !== "battle") camYaw += dt * 0.035;
  const cy = Math.sin(camPitch) * camDist,
    r = Math.cos(camPitch) * camDist;
  camera.position.set(camTarget.x + Math.sin(camYaw) * r, camTarget.y + cy, camTarget.z + Math.cos(camYaw) * r);
  camera.lookAt(camTarget);
  if (shake > 0.001) {
    camera.position.x += rnd(-shake, shake);
    camera.position.y += rnd(-shake, shake) * 0.6;
    camera.position.z += rnd(-shake, shake);
    shake *= 0.86;
  }
  emberLight.position.set(7, 2.6 + Math.sin(t * 2) * 0.4, 0);
  syncFoeBars();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
