/* SnowCraft — browser remake of the 1999 Nicholson NY snowball fight.
   Original: Macromedia Director 8 projector (SnowCraft.exe), preserved at
   https://archive.org/details/snowcraft_201912
   Mechanics from the archive description + level table / cast names extracted
   from the original binary. See README.md for what is observed vs inferred. */
(() => {
'use strict';

/* ---------------- constants ---------------- */
const W = 960, H = 600;
const FIELD = { x: 30, y: 30, w: W - 60, h: H - 62 };
const MIN_RANGE = 72, MAX_RANGE = 540;
const CHARGE_TIME = 1.15;          // seconds of holding for a full-power throw
const KID_HP = 3;
const RED = '#d42427', RED_D = '#a30f18', GREEN = '#159947', GREEN_D = '#0c6b31';
const REDS = 3;
// Level table recovered from the original: [#gd: 3,#level:1] 5/2 7/3 9/4 12/5 … 12/10
const greensForLevel = (lvl) => lvl <= 1 ? 3 : lvl === 2 ? 5 : lvl === 3 ? 7 : lvl === 4 ? 9 : 12;

if (!CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    r = Math.min(r || 0, w / 2, h / 2);
    this.moveTo(x + r, y);
    this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r);
    this.closePath();
    return this;
  };
}
const params = new URLSearchParams(location.search);
const startLevel = Math.min(10, Math.max(1, parseInt(params.get('level') || '1', 10) || 1));
const seedParam = params.has('seed') ? (parseInt(params.get('seed'), 10) >>> 0) : null;
const scoreParam = Math.max(0, parseInt(params.get('score') || '0', 10) || 0);
// Seeded challenge fields: ?seed=N fixes layouts/personalities for a shared run.
let runSeed = seedParam !== null ? seedParam : (Math.random() * 4294967295) >>> 0;
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
// Portrait phones: rotate the whole battlefield so the field fills the screen.
const portraitQuery = matchMedia('(orientation: portrait) and (max-width: 700px)');
let rotated = portraitQuery.matches;
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

/* ---------------- dom ---------------- */
const $ = (id) => document.getElementById(id);
const canvas = $('game'), ctx = canvas.getContext('2d');
const stageWrap = $('stageWrap'), overlay = $('overlay');
const hudLevel = $('hudLevel'), hudScore = $('hudScore'), hudRed = $('hudRed'), hudGreen = $('hudGreen');
const hintEl = $('hint'), bannerEl = $('banner'), bannerTitle = $('bannerTitle'), bannerSub = $('bannerSub');
const panelTitle = $('panelTitle'), panelSub = $('panelSub'), panelFine = $('panelFine');
const primaryBtn = $('primaryBtn'), panelStats = $('panelStats');
const soundBtn = $('soundBtn'), pauseBtn = $('pauseBtn'), fullBtn = $('fullBtn'), restartBtn = $('restartBtn');
const shareBtn = $('shareBtn'), srLive = $('srLive'), scoreShare = $('scoreShare');

/* ---------------- utils ---------------- */
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
let randFn = Math.random; // swapped to a seeded generator only while spawning a level
const rand = (a, b) => a + randFn() * (b - a);
const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
const gauss = () => (randFn() + randFn() + randFn() - 1.5) / 1.5; // ≈N(0,0.4)
const clampField = (k) => {
  k.x = clamp(k.x, FIELD.x + 16, FIELD.x + FIELD.w - 16);
  k.y = clamp(k.y, FIELD.y + 30, FIELD.y + FIELD.h - 6);
};
const clampPoint = (x, y) => ({
  x: clamp(x, FIELD.x + 10, FIELD.x + FIELD.w - 10),
  y: clamp(y, FIELD.y + 16, FIELD.y + FIELD.h - 6),
});
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
};
const announce = (msg) => { srLive.textContent = msg; };

/* ---------------- audio (synthesised, no assets) ---------------- */
let actx = null, masterGain = null;
let muted = store.get('snowcraft-muted') === '1';
function ensureAudio() {
  if (actx) { if (actx.state === 'suspended') actx.resume().catch(() => {}); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  actx = new AC();
  masterGain = actx.createGain();
  masterGain.gain.value = muted ? 0 : 0.85;
  masterGain.connect(actx.destination);
  startWind();
}
function tone(f0, f1, dur, type, vol, delay = 0) {
  if (!actx || muted) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(masterGain); o.start(t); o.stop(t + dur + 0.02);
}
function noiseBurst(dur, f0, f1, type, vol, delay = 0, q = 1) {
  if (!actx || muted) return;
  const t = actx.currentTime + delay;
  const len = Math.max(1, (dur * actx.sampleRate) | 0);
  const buf = actx.createBuffer(1, len, actx.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
  const src = actx.createBufferSource(); src.buffer = buf;
  const flt = actx.createBiquadFilter(); flt.type = type; flt.Q.value = q;
  flt.frequency.setValueAtTime(f0, t);
  flt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const g = actx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(flt); flt.connect(g); g.connect(masterGain); src.start(t);
}
const sfx = {
  whoosh(p) { noiseBurst(0.28, 500 + p * 300, 2100, 'bandpass', 0.35, 0, 1.4); },
  splat() { noiseBurst(0.16, 900, 220, 'lowpass', 0.5); tone(110, 55, 0.14, 'sine', 0.35); },
  hit(redTeam) { tone(redTeam ? 340 : 280, 130, 0.14, 'square', 0.22); noiseBurst(0.09, 1800, 700, 'highpass', 0.18); },
  chirp(redTeam) { const b = redTeam ? 760 : 540; tone(b, b * 1.35, 0.09, 'sine', 0.16); tone(b * 1.2, b * 0.8, 0.11, 'sine', 0.14, 0.09); },
  ko() { tone(520, 90, 0.35, 'sawtooth', 0.18); noiseBurst(0.3, 1200, 250, 'lowpass', 0.4); },
  win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.16, 'triangle', 0.22, i * 0.11)); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.97, 0.2, 'triangle', 0.2, i * 0.14)); },
  pluck() { tone(660, 880, 0.07, 'sine', 0.15); },
  bird() {
    const base = 2200 + Math.random() * 1400, n = 2 + (Math.random() * 3 | 0);
    for (let i = 0; i < n; i++) tone(base * (1 + Math.random() * 0.3), base * 0.75, 0.07, 'sine', 0.045, i * 0.11);
  },
};
// Ambient wind loop, started with the audio context.
function startWind() {
  if (!actx || startWind.done) return;
  startWind.done = true;
  const len = actx.sampleRate * 3;
  const buf = actx.createBuffer(1, len, actx.sampleRate);
  const ch = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.03 * w) / 1.03; ch[i] = last * 3.2; }
  const src = actx.createBufferSource(); src.buffer = buf; src.loop = true;
  const flt = actx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 420;
  const g = actx.createGain(); g.gain.value = 0.05;
  const lfo = actx.createOscillator(); lfo.frequency.value = 0.09;
  const lfoG = actx.createGain(); lfoG.gain.value = 0.022;
  lfo.connect(lfoG); lfoG.connect(g.gain);
  src.connect(flt); flt.connect(g); g.connect(masterGain);
  src.start(); lfo.start();
}

/* ---------------- world state ---------------- */
let phase = 'attract'; // attract | play | levelclear | endpending | gameover
let paused = false;
let level = 1, score = 0;
let kids = [], balls = [], parts = [], floats = [], prints = [], sparkles = [], splats = [];
let mounds = [];
let thrown = 0, hits = 0, combo = 0, bestCombo = 0;
let hitStop = 0;
let aimLock = null; // green kid locked as target (tap green / hover while holding / Q-E)
let hasThrown = store.get('snowcraft-thrown') === '1';
let time = 0;
let charger = null;        // {kid, t} — player holding to charge
let grabbed = null;        // kid being dragged by pointer
let kbSelected = null;     // kid selected by keyboard
let hoverKid = null, aimTarget = null;
let pointer = { x: -999, y: -999, id: null, down: false };
let grabOffset = { x: 0, y: 0 };
let transitionT = 0, attractResetT = 0;
let flakes = [];
const keys = new Set();
let best = parseInt(store.get('snowcraft-best') || '0', 10) || 0;

function makeKid(team, x, y) {
  return {
    team, x, y, vx: 0, vy: 0, kx: 0, ky: 0,
    hp: KID_HP, state: 'ready', stateT: 0,
    facing: team === 'red' ? -1 : 1,
    seed: Math.random() * 100, walkPhase: rand(0, 6),
    cooldown: 0, cockT: 0, cockDur: 1, planned: null, plannedPower: 0.5,
    tossT: 0, pending: null, hitT: 0, flashT: 0, deadT: 0,
    powerFrac: 0, agility: rand(0.85, 1.15), bandOff: rand(-20, 40), skillMul: rand(0.8, 1.25),
    aiTarget: null, aiStickT: 0, printT: 0, speed: 0,
  };
}
const teamColor = (k) => k.team === 'red' ? RED : GREEN;
const teamDark = (k) => k.team === 'red' ? RED_D : GREEN_D;
const opponentsOf = (k) => kids.filter(o => o.team !== k.team && o.hp > 0);
const alive = (team) => kids.filter(k => k.team === team && k.hp > 0);
function nearestOpponent(k) {
  let bestK = null, bd = 1e9;
  for (const o of opponentsOf(k)) { const d = dist(k.x, k.y, o.x, o.y); if (d < bd) { bd = d; bestK = o; } }
  return bestK;
}

function greenSlots(n) {
  const base = {
    3: [[105, 118], [258, 208], [348, 104]],
    5: [[105, 118], [258, 208], [348, 104], [168, 218], [428, 158]],
    7: [[95, 108], [208, 94], [322, 122], [432, 104], [152, 208], [288, 224], [414, 202]],
  }[n];
  if (base) return base;
  const cols = n <= 9 ? 3 : 4, slots = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = (i / cols) | 0;
    slots.push([105 + c * 118, 100 + r * 62]);
  }
  return slots;
}
const RED_SLOTS = [[545, 352], [692, 298], [602, 458]];

function spawnLevel(n) {
  level = n; kids = []; balls = []; parts = []; floats = []; prints = []; splats = [];
  charger = null; grabbed = null; kbSelected = null; hoverKid = null; aimTarget = null; aimLock = null;
  transitionT = 0; attractResetT = 0;
  const prevRand = randFn;
  randFn = mulberry32((runSeed ^ Math.imul(n + 1, 0x9E3779B9)) >>> 0);
  for (const [x, y] of RED_SLOTS) {
    const k = makeKid('red', x + rand(-16, 16), y + rand(-12, 12));
    kids.push(k);
  }
  for (const [x, y] of greenSlots(greensForLevel(n))) {
    const k = makeKid('green', x + rand(-14, 14), y + rand(-10, 10));
    k.cooldown = rand(1.0, 2.4) * Math.max(0.55, 1.15 - n * 0.05);
    kids.push(k);
  }
  mounds = [
    { x: 258 + rand(-15, 15), y: 256, rx: 88, ry: 38, seed: rand(0, 9) },
    { x: 702 + rand(-15, 15), y: 404, rx: 92, ry: 40, seed: rand(0, 9) },
  ];
  sparkles = [];
  for (let i = 0; i < 120; i++) sparkles.push({ x: rand(6, W - 6), y: rand(6, H - 6), s: rand(0, 100) });
  randFn = prevRand;
  updateHud(true);
}

/* ---------------- balls & hits ---------------- */
function spawnBall(fromKid, tx, ty, powerFrac) {
  const sx = fromKid.x + fromKid.facing * 8, sy = fromKid.y - 14;
  const d = dist(sx, sy, tx, ty);
  balls.push({
    sx, sy, tx, ty, t: 0, dur: clamp(0.42 + d / 720, 0.45, 1.25),
    team: fromKid.team, power: powerFrac, peak: clamp(d * 0.34, 26, 110),
    trailT: 0, x: sx, y: sy, z: 0, alerted: false,
  });
  if (phase === 'play' && fromKid.team === 'red') thrown++;
  sfx.whoosh(powerFrac);
}
function burst(x, y, n, color, speed, life, size) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), sp = rand(speed * 0.3, speed);
    parts.push({
      type: 'dot', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - speed * rand(0.5, 1.3),
      r: rand(size * 0.5, size), life: rand(life * 0.6, life), t: 0, color,
    });
  }
}
function ringP(x, y, color) { parts.push({ type: 'ring', x, y, r: 6, vr: 150, life: 0.4, t: 0, color }); }
function starP(x, y, n, color) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), sp = rand(60, 170);
    parts.push({ type: 'star', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 70, r: rand(5, 9), life: rand(0.4, 0.7), t: 0, color, rot: rand(0, 6), vr: rand(-8, 8) });
  }
}
function floatText(x, y, text, color, size = 21) {
  floats.push({ x, y, text, color, size, t: 0, life: 1.15 });
}
function landBall(b) {
  splats.push({ x: b.tx, y: b.ty, t: 0, life: 6, r: 12 + b.power * 10, seed: rand(0, 9) });
  if (splats.length > 26) splats.shift();
  const splashR = 30 + b.power * 12;
  burst(b.tx, b.ty - 4, 16, '#ffffff', 150, 0.55, 4.5);
  burst(b.tx, b.ty - 4, 7, '#cfe3f5', 90, 0.5, 3.5);
  ringP(b.tx, b.ty, 'rgba(120,160,200,0.7)');
  sfx.splat();
  let victim = null, bd = splashR;
  for (const k of kids) {
    if (k.team === b.team || k.hp <= 0) continue;
    const d = dist(b.tx, b.ty, k.x, k.y);
    if (d < bd) { bd = d; victim = k; }
  }
  if (victim) hitKid(victim, b);
}
function hitKid(v, ball) {
  if (v.hp <= 0) return;
  v.hp--; v.flashT = 0.28;
  const kb = 150;
  const ang = Math.atan2(v.y - ball.ty, v.x - ball.tx);
  v.kx += Math.cos(ang) * kb; v.ky += Math.sin(ang) * kb * 0.7;
  starP(v.x, v.y - 40, 6, '#ffb52e');
  burst(v.x, v.y - 26, 8, '#ffffff', 110, 0.45, 3.5);
  sfx.hit(v.team === 'red');
  // A hit kid cannot be dragging / charging any more.
  if (charger && charger.kid === v) { charger = null; }
  if (grabbed === v) grabbed = null;
  pointer.down = false;

  // combo: consecutive green hits without a red being hit build a bonus
  const playerScored = phase === 'play' && ball.team === 'red' && v.team === 'green';
  if (playerScored) {
    hits++; combo++; bestCombo = Math.max(bestCombo, combo);
    hitStop = Math.max(hitStop, v.hp <= 0 ? 0.13 : 0.05);
  } else if (phase === 'play' && v.team === 'red' && ball.team === 'green') {
    combo = 0;
  }
  if (v.hp <= 0) {
    v.state = 'dead'; v.deadT = 0;
    burst(v.x, v.y - 20, 22, '#ffffff', 200, 0.8, 5);
    burst(v.x, v.y - 10, 10, '#bcd6ee', 120, 0.7, 4);
    ringP(v.x, v.y, 'rgba(90,130,170,0.8)');
    floatText(v.x, v.y - 78, 'K.O.!', v.team === 'red' ? '#ff5a5e' : '#37d67a', 26);
    sfx.ko(); sfx.chirp(v.team === 'red');
    if (!reduceMotion) shake.t = 0.25;
    if (playerScored) {
      const pts = 500 + (combo - 1) * 50;
      score += pts; floatText(v.x, v.y - 104, `+${pts}`, '#ffb52e', 20);
      if (combo >= 2) floatText(v.x, v.y - 126, `COMBO x${combo}`, '#ffd76a', 15);
    }
    announce(v.team === 'red' ? 'A red kid is down.' : 'Green kid down!');
    checkEnd();
  } else {
    v.state = 'hit'; v.hitT = v.hp === 1 ? 0.55 : 0.5;
    sfx.chirp(v.team === 'red');
    if (playerScored) {
      const pts = 100 + (combo - 1) * 50;
      score += pts; floatText(v.x, v.y - 78, `+${pts}`, '#ffb52e', 17);
      if (combo >= 2) floatText(v.x, v.y - 98, `COMBO x${combo}`, '#ffd76a', 14);
    } else if (v.team === 'red' && phase === 'play') {
      floatText(v.x, v.y - 78, 'Ouch!', '#ff5a5e', 16);
    }
  }
  updateHud(true);
}

/* ---------------- throw sequencing ---------------- */
function startToss(k, tx, ty, powerFrac) {
  k.state = 'toss'; k.tossT = 0;
  k.pending = { tx, ty, power: powerFrac, delay: 0.15 };
  k.facing = tx >= k.x ? 1 : -1;
}
function playerAim(kid, powerFrac) {
  const target = (aimLock && aimLock.hp > 0 && aimLock.team !== kid.team) ? aimLock : nearestOpponent(kid);
  if (!target) return null;
  const d = dist(kid.x, kid.y, target.x, target.y);
  const range = MIN_RANGE + powerFrac * (MAX_RANGE - MIN_RANGE);
  const ux = (target.x - kid.x) / (d || 1), uy = (target.y - kid.y) / (d || 1);
  return {
    target, dist: d,
    endX: kid.x + ux * range, endY: kid.y + uy * range,
    needed: clamp((d - MIN_RANGE) / (MAX_RANGE - MIN_RANGE), 0, 1),
    reachable: d <= MAX_RANGE,
  };
}
function releaseCharger() {
  if (!charger) return;
  const { kid, t } = charger;
  charger = null; grabbed = null; pointer.down = false; aimLock = null;
  if (!hasThrown) { hasThrown = true; store.set('snowcraft-thrown', '1'); }
  if (kid.hp <= 0 || kid.state === 'hit' || kid.state === 'daze' || kid.state === 'dead') return;
  const p = clamp(t / CHARGE_TIME, 0, 1);
  kid.powerFrac = 0;
  if (p < 0.06) { // too weak: the snowball just drops
    kid.state = 'toss'; kid.tossT = 0;
    kid.pending = { tx: kid.x + kid.facing * 18, ty: kid.y + 14, power: 0, delay: 0.15 };
    return;
  }
  const aim = playerAim(kid, p);
  if (!aim) { kid.state = 'ready'; return; }
  startToss(kid, aim.endX, aim.endY, p);
  kid.cooldown = 0.22;
}
function cancelCharger() {
  if (charger && charger.kid.state === 'cock') charger.kid.state = 'ready';
  charger = null; grabbed = null; pointer.down = false;
  if (kbSelected && kbSelected.state === 'cock') kbSelected.state = 'ready';
}

/* ---------------- AI (the greens — and the reds in attract mode) ---------------- */
function aiSkillFor(k) { return k.team === 'green' ? level : 3; }
function actAI(k, dt) {
  const skill = aiSkillFor(k);
  // Mind a sticky target, re-picking every few seconds.
  k.aiStickT -= dt;
  if (!k.aiTarget || k.aiTarget.hp <= 0 || k.aiStickT <= 0) {
    let t = nearestOpponent(k);
    if (t && Math.random() < 0.3) { // sometimes pick the second-nearest, like a kid would
      const others = opponentsOf(k).filter(o => o !== t).sort((a, b) => dist(k.x, k.y, a.x, a.y) - dist(k.x, k.y, b.x, b.y));
      if (others[0]) t = others[0];
    }
    // Don't pile every throw onto one kid: spread fire when teammates already target them.
    if (t) {
      const targetedBy = kids.filter(o => o !== k && o.team === k.team && o.aiTarget === t).length;
      if (targetedBy >= 2) {
        const alts = opponentsOf(k).filter(o => o !== t).sort((a, b) => dist(k.x, k.y, a.x, a.y) - dist(k.x, k.y, b.x, b.y));
        if (alts[0]) t = alts[0];
      }
    }
    k.aiTarget = t; k.aiStickT = rand(1.6, 3.2);
  }
  const target = k.aiTarget;
  if (!target || target.hp <= 0) return;
  k.cooldown -= dt;
  const dx = target.x - k.x, dy = target.y - k.y;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d, uy = dy / d;
  const bandLow = 238 + k.bandOff, bandHigh = bandLow + 150;
  let radial = 0;
  if (d > bandHigh) radial = 1; else if (d < bandLow) radial = -1;
  const strafeAmt = radial === 0 ? Math.sin(time * 0.45 + k.seed) * 0.8 : Math.sin(time * 0.7 + k.seed * 2) * 0.25;
  let mx = ux * radial + -uy * strafeAmt;
  let my = uy * radial + ux * strafeAmt;
  // Keep off teammates.
  for (const o of kids) {
    if (o === k || o.team !== k.team || o.hp <= 0) continue;
    const sx = k.x - o.x, sy = k.y - o.y, sd = Math.hypot(sx, sy);
    if (sd > 0.1 && sd < 52) { mx += (sx / sd) * 0.9; my += (sy / sd) * 0.9; }
  }
  const ml = Math.hypot(mx, my);
  if (ml > 0.05) {
    const speed = Math.min(92, 50 + skill * 4) * k.agility;
    k.x += (mx / ml) * speed * dt;
    k.y += (my / ml) * speed * dt;
  }
  // Start a throw when in range and a throwing slot is free.
  if (k.state === 'ready' || k.state === 'walk') {
    const cocking = kids.filter(o => o.team === k.team && o.state === 'cock').length;
    const maxCocking = skill < 3 ? 2 : 3;
    if (k.cooldown <= 0 && d > 165 && d < MAX_RANGE - 6 && cocking < maxCocking && Math.random() < dt * 0.85) {
      const flightDur = clamp(0.42 + d / 720, 0.45, 1.25);
      const lead = clamp(0.22 + skill * 0.07, 0.25, 0.88);
      const px = target.x + target.vx * flightDur * lead;
      const py = target.y + target.vy * flightDur * lead;
      const sigma = clamp(88 - skill * 6.2, 22, 88) * clamp(d / 380, 0.6, 1.35) * k.skillMul;
      const land = clampPoint(px + gauss() * sigma * 2.2, py + gauss() * sigma * 2.2);
      k.planned = land;
      k.plannedPower = clamp((dist(k.x, k.y, land.x, land.y) - MIN_RANGE) / (MAX_RANGE - MIN_RANGE), 0.08, 1);
      k.cockDur = clamp(1.06 - skill * 0.05, 0.55, 1.06) * rand(0.85, 1.2);
      k.cockT = 0; k.state = 'cock';
    }
  }
}

/* ---------------- end-of-level flow ---------------- */
function checkEnd() {
  if (phase === 'attract') {
    if ((alive('red').length === 0 || alive('green').length === 0) && attractResetT <= 0) attractResetT = 1.6;
    return;
  }
  if (phase !== 'play') return;
  if (alive('green').length === 0) {
    phase = 'levelclear'; transitionT = 2.5;
    score += 1000;
    for (const k of alive('red')) { k.state = 'yea'; k.stateT = 2.5; }
    banner('Level clear!', `+1000 bonus · Score ${score}`);
    sfx.win(); announce(`Level ${level} clear.`);
  } else if (alive('red').length === 0) {
    phase = 'endpending'; transitionT = 1.5;
    for (const k of alive('green')) { k.state = 'yea'; k.stateT = 1.5; }
  }
  updateHud(true);
}
let bannerTimeout = null;
function banner(title, sub, ms = 2200) {
  bannerTitle.textContent = title;
  bannerSub.textContent = sub || '';
  bannerSub.style.display = sub ? '' : 'none';
  bannerEl.classList.add('show');
  clearTimeout(bannerTimeout);
  bannerTimeout = setTimeout(() => bannerEl.classList.remove('show'), ms);
}
const shake = { t: 0 };

/* ---------------- update ---------------- */
function updateKid(k, dt) {
  const px = k.x, py = k.y;
  k.flashT = Math.max(0, k.flashT - dt);
  k.stateT -= dt;

  // --- state timers ---
  if (k.state === 'cock' && k.team === 'green') {
    k.cockT += dt;
    k.powerFrac = clamp(k.cockT / k.cockDur, 0, 1);
    if (k.cockT >= k.cockDur && k.hp > 0 && k.planned) {
      startToss(k, k.planned.x, k.planned.y, k.plannedPower);
      k.cooldown = rand(1.7, 3.1) - Math.min(1.1, level * 0.09);
      k.powerFrac = 0;
    }
  } else if (k.state === 'cock' && phase === 'attract' && k.team === 'red') {
    k.cockT += dt;
    k.powerFrac = clamp(k.cockT / k.cockDur, 0, 1);
    if (k.cockT >= k.cockDur && k.hp > 0 && k.planned) {
      startToss(k, k.planned.x, k.planned.y, k.plannedPower);
      k.cooldown = rand(1.7, 3.0);
      k.powerFrac = 0;
    }
  } else if (k.state === 'toss') {
    k.tossT += dt;
    if (k.pending && k.tossT >= k.pending.delay && k.hp > 0) {
      spawnBall(k, k.pending.tx, k.pending.ty, k.pending.power);
      k.pending = null;
    }
    if (k.tossT > 0.45) { k.state = 'ready'; k.stateT = 0; }
  } else if (k.state === 'hit') {
    k.hitT -= dt;
    if (k.hitT <= 0 && k.hp > 0) {
      if (k.hp === 1) { k.state = 'daze'; k.stateT = 1.15; }
      else { k.state = 'recover'; k.stateT = 0.35; }
    }
  } else if (k.state === 'daze') {
    if (k.stateT <= 0 && k.hp > 0) { k.state = 'recover'; k.stateT = 0.35; }
  } else if (k.state === 'recover') {
    if (k.stateT <= 0 && k.hp > 0) k.state = 'ready';
  } else if (k.state === 'yea') {
    if (k.stateT <= 0 && k.hp > 0) k.state = 'ready';
  } else if (k.state === 'dead') {
    k.deadT += dt;
  }

  const busy = ['hit', 'daze', 'dead', 'toss', 'recover', 'yea'].includes(k.state);
  const chargingPlayer = charger && charger.kid === k;

  // --- movement ---
  // While cocking a throw the kid can still be dragged / walked around (original rule).
  if (k.hp > 0 && !busy) {
    if (grabbed === k && pointer.down) {
      const tx = pointer.x + grabOffset.x, ty = pointer.y + grabOffset.y;
      const d = dist(k.x, k.y, tx, ty);
      if (d > 2) {
        const step = Math.min(d, 660 * dt);
        k.x += ((tx - k.x) / d) * step;
        k.y += ((ty - k.y) / d) * step;
      }
    } else if (phase === 'play' && k.team === 'red' && kbSelected === k) {
      moveByKeys(k, dt, chargingPlayer && k.state === 'cock' ? 0.55 : 1);
    } else if ((k.team === 'green' || phase === 'attract') && k.state !== 'cock') {
      actAI(k, dt);
    }
  }

  // knockback
  k.x += k.kx * dt; k.y += k.ky * dt;
  k.kx *= Math.exp(-6 * dt); k.ky *= Math.exp(-6 * dt);
  clampField(k);

  // velocity + walk cycle + footprints
  const instVx = dt > 0 ? (k.x - px) / dt : 0, instVy = dt > 0 ? (k.y - py) / dt : 0;
  k.vx = lerp(k.vx, instVx, 0.35); k.vy = lerp(k.vy, instVy, 0.35);
  k.speed = Math.hypot(k.vx, k.vy);
  if (k.hp > 0 && !busy && k.speed > 18) {
    k.walkPhase += dt * (4 + k.speed * 0.05);
    if (k.state === 'ready') k.state = 'walk';
    k.printT -= dt;
    if (k.printT <= 0) {
      k.printT = rand(0.14, 0.22);
      prints.push({ x: k.x + rand(-4, 4), y: k.y + 2, a: Math.atan2(k.vy, k.vx), t: 0, life: 7 });
      if (prints.length > 90) prints.shift();
    }
  } else if (k.state === 'walk' && k.hp > 0) {
    k.state = 'ready';
  }

  // facing: toward the current opponent / aim
  if (k.hp > 0) {
    let fx = null;
    if (chargingPlayer) { const a = playerAim(k, clamp(charger.t / CHARGE_TIME, 0, 1)); if (a) fx = a.target.x; }
    else if (k.planned && k.state === 'cock') fx = k.planned.x;
    else { const t = k.aiTarget && k.aiTarget.hp > 0 ? k.aiTarget : nearestOpponent(k); if (t) fx = t.x; }
    if (fx !== null && Math.abs(fx - k.x) > 8) k.facing = fx >= k.x ? 1 : -1;
  }
}
function moveByKeys(k, dt, scale = 1) {
  let dx = 0, dy = 0;
  if (keys.has('arrowleft') || keys.has('a')) dx -= 1;
  if (keys.has('arrowright') || keys.has('d')) dx += 1;
  if (keys.has('arrowup') || keys.has('w')) dy -= 1;
  if (keys.has('arrowdown') || keys.has('s')) dy += 1;
  if (!dx && !dy) return;
  const l = Math.hypot(dx, dy), sp = 330 * scale * dt;
  k.x += (dx / l) * sp; k.y += (dy / l) * sp;
}

function update(dt) {
  time += dt;
  shake.t = Math.max(0, shake.t - dt);

  if (charger) {
    charger.t += dt;
    const k = charger.kid;
    if (k.hp <= 0 || k.state === 'hit' || k.state === 'daze' || k.state === 'dead') cancelCharger();
    else { k.state = 'cock'; k.powerFrac = clamp(charger.t / CHARGE_TIME, 0, 1); }
  }
  aimTarget = charger ? (playerAim(charger.kid, charger.kid.powerFrac) || {}).target || null : null;

  for (const k of kids) updateKid(k, dt);

  // balls
  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i];
    b.t += dt / b.dur;
    const e = Math.min(1, b.t);
    b.x = lerp(b.sx, b.tx, e); b.y = lerp(b.sy, b.ty, e);
    b.z = Math.sin(Math.PI * e) * b.peak;
    // Greens who see it coming may sidestep (more likely at low power / high level).
    if (!b.alerted && b.team === 'red' && e > 0.3) {
      b.alerted = true;
      let victim = null, bd = 68;
      for (const k of kids) {
        if (k.team !== 'green' || k.hp <= 0) continue;
        const d = dist(b.tx, b.ty, k.x, k.y);
        if (d < bd) { bd = d; victim = k; }
      }
      if (victim && victim.state !== 'hit' && victim.state !== 'daze' && victim.state !== 'dead') {
        const pDodge = clamp((0.3 + level * 0.05) * (1.25 - b.power), 0.05, 0.75);
        if (Math.random() < pDodge) {
          const tl = dist(b.sx, b.sy, b.tx, b.ty) || 1;
          const pxn = -(b.ty - b.sy) / tl, pyn = (b.tx - b.sx) / tl;
          const side = (victim.x - b.tx) * pxn + (victim.y - b.ty) * pyn >= 0 ? 1 : -1;
          victim.kx += pxn * side * 210; victim.ky += pyn * side * 150;
          burst(victim.x, victim.y - 6, 5, '#ffffff', 70, 0.35, 2.6);
        }
      }
    }
    b.trailT -= dt;
    if (b.trailT <= 0 && e < 1) {
      b.trailT = 0.03;
      parts.push({ type: 'dot', x: b.x, y: b.y - b.z, vx: 0, vy: 6, r: 2.2, life: 0.3, t: 0, color: 'rgba(255,255,255,0.75)' });
    }
    if (b.t >= 1) { balls.splice(i, 1); landBall(b); }
  }
  // particles / floats / prints
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.t += dt;
    if (p.t >= p.life) { parts.splice(i, 1); continue; }
    if (p.type === 'ring') { p.r += p.vr * dt; continue; }
    p.vy += 520 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.rot !== undefined) p.rot += p.vr * dt;
  }
  for (let i = floats.length - 1; i >= 0; i--) { const f = floats[i]; f.t += dt; f.y -= 26 * dt; if (f.t >= f.life) floats.splice(i, 1); }
  for (let i = prints.length - 1; i >= 0; i--) { const p = prints[i]; p.t += dt; if (p.t >= p.life) prints.splice(i, 1); }
  for (let i = splats.length - 1; i >= 0; i--) { const sp = splats[i]; sp.t += dt; if (sp.t >= sp.life) splats.splice(i, 1); }
  // occasional birdsong (the original cast has bird_tweets / short_chirps)
  if ((phase === 'play' || phase === 'attract') && Math.random() < dt * 0.06) sfx.bird();
  // snowfall
  for (const f of flakes) {
    f.y += f.spd * dt; f.x += Math.sin(time * 0.8 + f.ph) * 12 * dt + 6 * dt;
    if (f.y > H + 6) { f.y = -6; f.x = rand(0, W); }
    if (f.x > W + 6) f.x = -6;
  }
  // flow transitions
  if (phase === 'levelclear') {
    transitionT -= dt;
    if (transitionT <= 0) {
      const n = level + 1;
      spawnLevel(n);
      phase = 'play';
      banner(`Level ${n}`, `${greensForLevel(n)} greens — ${n > 10 ? 'they only get faster' : 'hold your nerve'}`);
      announce(`Level ${n}. ${greensForLevel(n)} green kids.`);
      updateHud(true);
    }
  } else if (phase === 'endpending') {
    transitionT -= dt;
    if (transitionT <= 0) gameOver();
  } else if (phase === 'attract' && attractResetT > 0) {
    attractResetT -= dt;
    if (attractResetT <= 0) { spawnLevel(2); }
  }
  updateHint();
  updateHud(false);
}

/* ---------------- drawing ---------------- */
function drawSnowGround() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#fdfeff'); g.addColorStop(0.55, '#f2f8fd'); g.addColorStop(1, '#e2eef8');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // soft blue drifts
  ctx.fillStyle = 'rgba(170,200,230,0.09)';
  for (const [x, y, rx, ry] of [[180, 120, 240, 60], [760, 180, 260, 70], [480, 520, 340, 80], [120, 470, 200, 60]]) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, -0.12, 0, Math.PI * 2); ctx.fill();
  }
  // sparkles
  ctx.fillStyle = '#ffffff';
  for (const s of sparkles) {
    const a = 0.35 + 0.65 * Math.abs(Math.sin(time * 1.7 + s.s));
    ctx.globalAlpha = a * 0.8;
    ctx.beginPath(); ctx.arc(s.x, s.y, 1.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // footprints
  for (const p of prints) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
    ctx.fillStyle = `rgba(150,180,215,${0.5 * (1 - p.t / p.life)})`;
    ctx.beginPath(); ctx.ellipse(0, 0, 5, 2.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // old snowball splats slowly melt into the field
  for (const sp of splats) {
    const a = 0.55 * (1 - sp.t / sp.life);
    ctx.fillStyle = `rgba(205,228,248,${a})`;
    ctx.beginPath();
    ctx.ellipse(sp.x, sp.y, sp.r, sp.r * 0.42, 0.3, 0, Math.PI * 2);
    ctx.ellipse(sp.x - sp.r * 0.7, sp.y + 2, sp.r * 0.45, sp.r * 0.2, 0.3, 0, Math.PI * 2);
    ctx.ellipse(sp.x + sp.r * 0.75, sp.y - 1, sp.r * 0.38, sp.r * 0.18, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(255,255,255,${a + 0.15})`;
    ctx.beginPath(); ctx.ellipse(sp.x - sp.r * 0.2, sp.y - sp.r * 0.12, sp.r * 0.4, sp.r * 0.16, 0.3, 0, Math.PI * 2); ctx.fill();
  }
  // vignette edges
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
  v.addColorStop(0, 'rgba(90,130,170,0)'); v.addColorStop(1, 'rgba(90,130,170,0.20)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(13,36,56,0.25)'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, W - 2, H - 2);
}
function drawMound(m) {
  ctx.save(); ctx.translate(m.x, m.y);
  // ground shadow the pile sits in
  ctx.fillStyle = 'rgba(110,150,195,0.26)';
  ctx.beginPath(); ctx.ellipse(5, m.ry * 0.34, rotated ? m.ry * 0.9 : m.rx * 1.0, rotated ? m.rx * 0.9 : m.ry * 0.34, 0, 0, Math.PI * 2); ctx.fill();
  if (rotated) ctx.rotate(-Math.PI / 2); // keep the pile dome-up on screen
  const g = ctx.createLinearGradient(0, -m.ry * 1.15, 0, m.ry * 0.5);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.65, '#eef6fd'); g.addColorStop(1, '#cfE4f6');
  ctx.fillStyle = g;
  ctx.strokeStyle = 'rgba(120,162,205,0.65)'; ctx.lineWidth = 2.4;
  ctx.beginPath();
  const pts = 22;
  for (let i = 0; i <= pts; i++) {
    const a = Math.PI + (i / pts) * Math.PI;
    const bump = 1 + 0.1 * Math.sin(a * 3 + m.seed) + 0.06 * Math.sin(a * 7 + m.seed * 2);
    const x = Math.cos(a) * m.rx, y = Math.sin(a) * m.ry * bump + m.ry * 0.34;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.lineTo(m.rx, m.ry * 0.34); ctx.lineTo(-m.rx, m.ry * 0.34); ctx.closePath(); ctx.fill(); ctx.stroke();
  // scooped hollow like the original mounds (kept light so it reads as snow, not water)
  ctx.fillStyle = 'rgba(178,211,240,0.5)';
  ctx.beginPath(); ctx.ellipse(m.rx * 0.16, -m.ry * 0.3, m.rx * 0.44, m.ry * 0.34, -0.15, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(m.rx * 0.16, -m.ry * 0.34, m.rx * 0.44, m.ry * 0.34, -0.15, Math.PI * 1.05, Math.PI * 1.75); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  for (let i = 0; i < 7; i++) {
    const x = -m.rx * 0.72 + ((i * 31 + m.seed * 17) % (m.rx * 1.44));
    ctx.beginPath(); ctx.arc(x, -m.ry * 0.55 + (i % 3) * 5, 1.9, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
function drawStar(x, y, r, rot, color) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.fillStyle = color; ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r, a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
    i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  }
  ctx.closePath(); ctx.fill(); ctx.restore();
}
function arm(k, sx, sy, hx, hy, upper) {
  ctx.strokeStyle = upper; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo((sx + hx) / 2 + k.facing * 2, (sy + hy) / 2 + 3, hx, hy); ctx.stroke();
  ctx.fillStyle = teamDark(k);
  ctx.beginPath(); ctx.arc(hx, hy, 4.6, 0, Math.PI * 2); ctx.fill(); // mitten
  return { x: hx, y: hy };
}
function snowballInHand(x, y, r) {
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#dbe9f5';
  ctx.beginPath(); ctx.arc(x - r * 0.25, y + r * 0.35, r * 0.55, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.28, 0, Math.PI * 2); ctx.fill();
}
function drawKidBody(k) {
  const coat = teamColor(k), coatD = teamDark(k);
  const walking = k.state === 'walk' && k.speed > 18;
  const walkSwing = walking ? Math.sin(k.walkPhase) : 0;
  const bob = walking ? Math.abs(Math.sin(k.walkPhase)) * 1.8 : Math.sin(time * 2 + k.seed) * 0.8;
  const hop = k.state === 'yea' ? Math.abs(Math.sin(time * 9 + k.seed)) * 5 : 0;
  const yo = -bob - hop;
  const f = k.facing;

  // shadow
  ctx.fillStyle = 'rgba(95,130,175,0.38)';
  ctx.beginPath(); ctx.ellipse(7, 2, 17 - hop * 0.4, 5.5, 0, 0, Math.PI * 2); ctx.fill();

  // legs + boots
  ctx.fillStyle = '#2b3a9e';
  for (const s of [-1, 1]) {
    const lift = walking ? Math.max(0, Math.sin(k.walkPhase + (s > 0 ? 0 : Math.PI))) * 3 : 0;
    const lx = s * 6.5 + (walking ? walkSwing * s * 3 : 0);
    ctx.beginPath(); ctx.roundRect(lx - 3.4, -11 - lift + yo * 0.3, 6.8, 10, 3); ctx.fill();
    ctx.fillStyle = '#1b245e';
    ctx.beginPath(); ctx.roundRect(lx - 4 + f * 1.6, -3.4 - lift + yo * 0.3, 8.4, 4.6, 2.2); ctx.fill();
    ctx.fillStyle = '#2b3a9e';
  }

  // back arm + front arm positions per state
  const shF = { x: f * 10, y: -32 + yo }, shB = { x: -f * 8, y: -32 + yo };
  let handF = { x: f * 17, y: -20 + yo }, handB = { x: -f * 15, y: -17 + yo };
  let ballAt = null;
  if (k.state === 'cock') {
    const p = k.powerFrac;
    const shakeAmp = (charger && charger.kid === k) ? p * 2.2 : p * 1.2;
    handF = { x: -f * (6 + p * 6) + rand(-shakeAmp, shakeAmp), y: -46 - p * 4 + yo + rand(-shakeAmp, shakeAmp) };
    ballAt = { x: handF.x + f * 3, y: handF.y - 4, r: 4 + Math.round(p * 8) * 0.85 };
  } else if (k.state === 'toss') {
    const t = clamp(k.tossT / 0.22, 0, 1);
    handF = { x: lerp(-f * 10, f * 21, t), y: lerp(-46, -36, t) + yo };
  } else if (k.state === 'hit' || k.state === 'daze') {
    handF = { x: f * 16, y: -44 + yo }; handB = { x: -f * 16, y: -42 + yo };
    if (k.state === 'daze') { handF.y += 5; handB.y += 5; }
  } else if (k.state === 'yea') {
    handF = { x: f * 15, y: -48 + yo }; handB = { x: -f * 15, y: -48 + yo };
  } else if (walking) {
    handF = { x: f * 15 + walkSwing * 4, y: -19 + yo };
    handB = { x: -f * 14 - walkSwing * 4, y: -18 + yo };
    ballAt = { x: handF.x + f * 2, y: handF.y - 5, r: 4.6 };
  } else {
    ballAt = { x: handF.x + f * 2, y: handF.y - 5, r: 4.8 }; // ready: snowball in hand
  }
  arm(k, shB.x, shB.y, handB.x, handB.y, coatD);

  // coat body
  const bodyG = ctx.createLinearGradient(-14, 0, 14, 0);
  bodyG.addColorStop(0, coat); bodyG.addColorStop(0.72, coat); bodyG.addColorStop(1, coatD);
  ctx.fillStyle = bodyG;
  ctx.beginPath();
  ctx.moveTo(-11, -38 + yo);
  ctx.quadraticCurveTo(-17, -20 + yo, -15, -8 + yo);
  ctx.quadraticCurveTo(0, -3.5 + yo, 15, -8 + yo);
  ctx.quadraticCurveTo(17, -20 + yo, 11, -38 + yo);
  ctx.quadraticCurveTo(0, -42 + yo, -11, -38 + yo);
  ctx.fill();
  // white hem + buttons
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath(); ctx.ellipse(0, -7.5 + yo, 14.6, 3.4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.arc(f * 3, -26 + yo, 1.7, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(f * 3, -17 + yo, 1.7, 0, Math.PI * 2); ctx.fill();

  arm(k, shF.x, shF.y, handF.x, handF.y, coat);
  if (ballAt) snowballInHand(ballAt.x, ballAt.y, ballAt.r);

  // scarf
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.ellipse(f * 2, -39 + yo, 10.5, 4.6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = coatD;
  ctx.fillRect(f * 2 - 8, -41 + yo, 4, 3.4); ctx.fillRect(f * 2 + 2, -41 + yo, 4, 3.4);

  // head
  const tilt = k.state === 'hit' ? Math.sin(time * 30) * 0.12 : k.state === 'daze' ? Math.sin(time * 3 + k.seed) * 0.3 : 0;
  ctx.save();
  ctx.translate(f * 2, -47 + yo); ctx.rotate(tilt);
  ctx.fillStyle = '#ffd9b0';
  ctx.beginPath(); ctx.arc(0, 0, 11.5, 0, Math.PI * 2); ctx.fill();
  // cheeks
  ctx.fillStyle = 'rgba(255,120,120,0.35)';
  ctx.beginPath(); ctx.arc(-6.5, 3, 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(6.5, 3, 2.6, 0, Math.PI * 2); ctx.fill();
  // eyes / mouth by state
  ctx.strokeStyle = '#26313d'; ctx.fillStyle = '#26313d'; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
  if (k.state === 'hit' || k.state === 'daze') {
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 4.6 - 2, -2.4); ctx.lineTo(s * 4.6 + 2, 1.6);
      ctx.moveTo(s * 4.6 + 2, -2.4); ctx.lineTo(s * 4.6 - 2, 1.6); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(0, 5.5, 2.2, 0, Math.PI * 2); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(-4.4 + f * 1.2, -1, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(4.4 + f * 1.2, -1, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(f * 1.2, 3.4, 3.4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  }
  // hat
  ctx.fillStyle = coat;
  ctx.beginPath(); ctx.arc(0, -3, 12.3, Math.PI, 0); ctx.fill();
  ctx.fillStyle = coatD;
  ctx.beginPath(); ctx.ellipse(0, -3.2, 12.3, 3.2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.roundRect(-12.8, -6.4, 25.6, 5.2, 2.6); ctx.fill();
  const pomBob = Math.sin(time * 3 + k.seed) * 1.2;
  ctx.beginPath(); ctx.arc(-f * 2, -17.5 + pomBob, 5.2, 0, Math.PI * 2); ctx.fill();
  // team emblem on the hat (shape, not just colour): reds circle, greens diamond
  ctx.fillStyle = '#ffffff';
  if (k.team === 'red') {
    ctx.beginPath(); ctx.arc(0, -9.5, 2.7, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(0, -13); ctx.lineTo(3.2, -9.5); ctx.lineTo(0, -6); ctx.lineTo(-3.2, -9.5); ctx.closePath(); ctx.fill();
  }
  ctx.restore();

  // daze stars
  if (k.state === 'daze') {
    for (let i = 0; i < 3; i++) {
      const a = time * 4 + (i * Math.PI * 2) / 3 + k.seed;
      drawStar(Math.cos(a) * 15, -64 + yo + Math.sin(a) * 4, 5.5, time * 3 + i, '#ffb52e');
    }
  }
  // hit flash
  if (k.flashT > 0) {
    ctx.fillStyle = `rgba(255,255,255,${k.flashT * 1.7})`;
    ctx.beginPath(); ctx.ellipse(0, -26 + yo, 19, 30, 0, 0, Math.PI * 2); ctx.fill();
  }
  // HP pips when damaged
  if (k.hp < KID_HP && k.hp > 0) {
    for (let i = 0; i < KID_HP; i++) {
      ctx.fillStyle = i < k.hp ? teamColor(k) : 'rgba(255,255,255,0.85)';
      ctx.strokeStyle = 'rgba(13,36,56,0.35)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(-9 + i * 9, -74 + yo, 3.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }
}
function drawDeadKid(k) {
  ctx.fillStyle = 'rgba(150,190,225,0.5)';
  ctx.beginPath(); ctx.ellipse(0, 3, 27, 8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = teamColor(k);
  ctx.beginPath(); ctx.ellipse(2, -6, 20, 9.5, -0.08, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = teamDark(k);
  ctx.beginPath(); ctx.ellipse(6, -3, 13, 6.5, -0.08, 0, Math.PI * 2); ctx.fill();
  // boots sticking up
  ctx.fillStyle = '#1b245e';
  ctx.beginPath(); ctx.roundRect(14, -14, 6, 11, 3); ctx.fill();
  ctx.beginPath(); ctx.roundRect(21, -11, 6, 9, 3); ctx.fill();
  // head resting on snow, X eyes
  ctx.fillStyle = '#ffd9b0';
  ctx.beginPath(); ctx.arc(-16, -9, 10.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#26313d'; ctx.lineWidth = 1.7; ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(-16 + s * 4 - 1.8, -12); ctx.lineTo(-16 + s * 4 + 1.8, -8.4);
    ctx.moveTo(-16 + s * 4 + 1.8, -12); ctx.lineTo(-16 + s * 4 - 1.8, -8.4); ctx.stroke();
  }
  ctx.fillStyle = teamColor(k);
  ctx.beginPath(); ctx.arc(-18, -15, 10, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(-21, -21, 4.4, 0, Math.PI * 2); ctx.fill();
  // snow dusting grows with time down
  const cover = clamp(k.deadT / 1.6, 0, 1);
  ctx.fillStyle = `rgba(255,255,255,${0.75 * cover})`;
  ctx.beginPath(); ctx.ellipse(3, -10, 16 * cover + 3, 5 * cover + 1.5, 0, Math.PI, 0); ctx.fill();
}
function drawKid(k) {
  ctx.save(); ctx.translate(k.x, k.y);
  // aim-target ring (gold, under the feet)
  if (aimTarget === k) {
    const pulse = 1 + Math.sin(time * 7) * 0.08;
    ctx.strokeStyle = 'rgba(255,181,46,0.95)'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.ellipse(0, 3, 25 * pulse, 9 * pulse, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(0, 3, 30 * pulse, 11 * pulse, 0, 0, Math.PI * 2); ctx.stroke();
  }
  // In portrait the ground plane is rotated; counter-rotate the sprite so the kid stays upright.
  if (rotated) ctx.rotate(-Math.PI / 2);
  if (k.hp <= 0) drawDeadKid(k); else drawKidBody(k);
  ctx.restore();

  // selection bullseye (original: appears when the pointer is over a red kid)
  const selected = (phase === 'play' && k.team === 'red' && (hoverKid === k || grabbed === k || kbSelected === k)) ||
    (charger && charger.kid === k);
  if (selected && k.hp > 0) {
    ctx.save(); ctx.translate(k.x, k.y - 28);
    const rot = time * 1.2;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(212,36,39,0.9)';
    ctx.setLineDash([10, 7]); ctx.lineDashOffset = -rot * 22;
    ctx.beginPath(); ctx.arc(0, 0, 27, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.setLineDash([10, 7]); ctx.lineDashOffset = 14 - rot * 22;
    ctx.beginPath(); ctx.arc(0, 0, 27, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(212,36,39,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 19, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  // charge ring with required-power gold tick
  if (charger && charger.kid === k && k.hp > 0) {
    const p = k.powerFrac;
    const aim = playerAim(k, p);
    ctx.save(); ctx.translate(k.x, k.y - 28);
    ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.arc(0, 0, 38, -Math.PI / 2, Math.PI * 1.5); ctx.stroke();
    ctx.strokeStyle = p > 0.9 ? '#ffb52e' : RED;
    ctx.beginPath(); ctx.arc(0, 0, 38, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); ctx.stroke();
    if (aim) {
      const a = -Math.PI / 2 + aim.needed * Math.PI * 2;
      const tx = Math.cos(a) * 38, ty = Math.sin(a) * 38;
      ctx.strokeStyle = '#ffb52e'; ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(tx * 0.82, ty * 0.82); ctx.lineTo(tx * 1.2, ty * 1.2); ctx.stroke();
      if (!aim.reachable) {
        ctx.fillStyle = '#ff5a5e'; ctx.font = 'bold 15px system-ui'; ctx.textAlign = 'center';
        ctx.save();
        if (rotated) ctx.rotate(-Math.PI / 2);
        ctx.fillText('too far — drag closer', 0, -52);
        ctx.restore();
      }
    }
    ctx.restore();
  }
}
function drawAimPreview() {
  if (!charger || !charger.kid.hp) return;
  const kid = charger.kid, p = kid.powerFrac;
  const aim = playerAim(kid, p);
  if (!aim) return;
  const onTarget = aim.target && dist(aim.endX, aim.endY, aim.target.x, aim.target.y) < 32;
  const sx = kid.x + kid.facing * 8, sy = kid.y - 14;
  const d = dist(sx, sy, aim.endX, aim.endY);
  const peak = clamp(d * 0.34, 26, 110);
  // ground guide
  ctx.save();
  ctx.strokeStyle = 'rgba(212,36,39,0.28)'; ctx.lineWidth = 2; ctx.setLineDash([6, 8]);
  ctx.beginPath(); ctx.moveTo(kid.x, kid.y); ctx.lineTo(aim.endX, aim.endY); ctx.stroke();
  ctx.setLineDash([]);
  // dotted flight arc
  for (let i = 1; i <= 14; i++) {
    const t = i / 15;
    const x = lerp(sx, aim.endX, t), y = lerp(sy, aim.endY, t) - Math.sin(Math.PI * t) * peak;
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.95)' : 'rgba(212,36,39,0.85)';
    ctx.beginPath(); ctx.arc(x, y, 3.4, 0, Math.PI * 2); ctx.fill();
  }
  // landing marker
  const pulse = 1 + Math.sin(time * 8) * 0.1;
  ctx.strokeStyle = onTarget ? '#ffb52e' : 'rgba(212,36,39,0.9)';
  ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.ellipse(aim.endX, aim.endY, rotated ? 8.5 * pulse : 21 * pulse, rotated ? 21 * pulse : 8.5 * pulse, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = onTarget ? '#ffb52e' : 'rgba(212,36,39,0.85)';
  ctx.beginPath(); ctx.ellipse(aim.endX, aim.endY, rotated ? 2.2 : 4.5, rotated ? 4.5 : 2.2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function drawBall(b) {
  const r = 4.6 + b.power * 4.2;
  const grow = 0.78 + Math.sin(Math.PI * clamp(b.t, 0, 1)) * 0.45;
  ctx.fillStyle = `rgba(95,130,175,${clamp(0.42 - b.z / 300, 0.12, 0.42)})`;
  ctx.beginPath(); ctx.ellipse(b.x, b.y + 2, rotated ? r * 0.42 * grow : r * 1.15 * grow, rotated ? r * 1.15 * grow : r * 0.42 * grow, 0, 0, Math.PI * 2); ctx.fill();
  const x = b.x, y = b.y - b.z;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(x, y, r * grow, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d5e5f4';
  ctx.beginPath(); ctx.arc(x - r * 0.22 * grow, y + r * 0.32 * grow, r * 0.55 * grow, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath(); ctx.arc(x - r * 0.3 * grow, y - r * 0.3 * grow, r * 0.26 * grow, 0, Math.PI * 2); ctx.fill();
}
function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#eef5fc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  if (rotated) {
    const s = canvas.width / H;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.scale(s, s);
    ctx.translate(-W / 2, -H / 2);
  } else {
    const s = canvas.width / W;
    ctx.scale(s, s);
  }
  if (shake.t > 0) {
    const m = shake.t * 22;
    ctx.translate(rand(-m, m) * 0.4, rand(-m, m) * 0.4);
  }
  drawSnowGround();
  // painter's order: mounds and kids sorted by ground y
  const drawables = [];
  for (const m of mounds) drawables.push({ y: m.y + m.ry * 0.55, mound: m });
  for (const k of kids) drawables.push({ y: k.y, kid: k });
  drawables.sort((a, b) => a.y - b.y);
  for (const d of drawables) { if (d.mound) drawMound(d.mound); else drawKid(d.kid); }
  drawAimPreview();
  for (const b of balls) drawBall(b);
  // particles
  for (const p of parts) {
    const alpha = 1 - p.t / p.life;
    if (p.type === 'ring') {
      ctx.strokeStyle = p.color; ctx.globalAlpha = alpha; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, rotated ? p.r * 0.38 : p.r, rotated ? p.r : p.r * 0.38, 0, 0, Math.PI * 2); ctx.stroke();
    } else if (p.type === 'star') {
      ctx.globalAlpha = alpha; drawStar(p.x, p.y, p.r * (0.6 + alpha * 0.4), p.rot || 0, p.color);
    } else {
      ctx.globalAlpha = alpha; ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  // floating texts
  ctx.textAlign = 'center';
  for (const f of floats) {
    const pop = f.t < 0.15 ? 0.6 + (f.t / 0.15) * 0.55 : 1.15 - clamp((f.t - 0.15) / 0.2, 0, 1) * 0.15;
    const alpha = f.t > f.life - 0.35 ? (f.life - f.t) / 0.35 : 1;
    ctx.save(); ctx.translate(f.x, f.y); if (rotated) ctx.rotate(-Math.PI / 2); ctx.scale(pop, pop); ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.font = `900 ${f.size}px ui-rounded, system-ui, sans-serif`;
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(13,36,56,0.85)';
    ctx.strokeText(f.text, 0, 0);
    ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  // snowfall on top
  ctx.fillStyle = '#ffffff';
  for (const f of flakes) {
    ctx.globalAlpha = 0.75;
    ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

/* ---------------- HUD / hint ---------------- */
const hudCache = { level: -1, score: -1, red: -1, green: -1 };
function updateHud(force) {
  const r = alive('red').length, g = alive('green').length;
  if (force || hudCache.level !== level) { hudLevel.textContent = level; hudCache.level = level; }
  if (force || hudCache.score !== score) { hudScore.textContent = score; hudCache.score = score; }
  if (force || hudCache.red !== r) { hudRed.textContent = r; hudCache.red = r; }
  if (force || hudCache.green !== g) { hudGreen.textContent = g; hudCache.green = g; }
}
let hintCache = '';
function updateHint() {
  let msg;
  if (phase === 'attract') msg = 'Live demo — press Play, grab a red kid';
  else if (charger) {
    if (!hasThrown) {
      const kid = charger.kid;
      const moved = charger.startX !== undefined ? dist(kid.x, kid.y, charger.startX, charger.startY) : 0;
      msg = moved > 70 ? 'Step 3: release on the gold tick!' : 'You’ve got one — drag to a good spot while holding; the ring charges';
    } else msg = 'Release to throw · aim for the gold tick';
  }
  else if (phase === 'play' && !hasThrown) msg = 'Step 1: press and hold a red kid';
  else if (phase === 'play') {
    msg = kbSelected && document.activeElement === canvas
      ? 'WASD / arrows move · hold Space to charge · Esc cancels'
      : (isTouch ? 'Drag a red kid · hold to charge · release to throw' : 'Hover a red kid, then drag · hold · release to throw');
  }
  else msg = hintCache;
  if (msg && msg !== hintCache) { hintEl.textContent = msg; hintCache = msg; }
}

/* ---------------- overlay / flow ---------------- */
let overlayMode = 'start';
function showOverlay(mode) {
  overlayMode = mode;
  overlay.dataset.mode = mode;
  overlay.hidden = false;
  panelStats.hidden = mode === 'start';
  scoreShare.classList.toggle('show', mode === 'gameover');
  if (mode === 'start') {
    panelTitle.innerHTML = 'SN<span class="o">O</span>W<span class="g">C</span>RAFT';
    panelSub.textContent = (scoreParam > 0 && seedParam !== null)
      ? `Challenge: a friend scored ${scoreParam} — beat it on this exact field.`
      : 'Three reds. A field of greens. All-out snowball war.';
    panelFine.textContent = 'Grab a red kid, drag & hold to charge, release to throw — longer hold, farther throw. The gold-ringed green is your target; release on the gold tick. Three hits puts a kid down.';
    primaryBtn.innerHTML = '▶&nbsp; PLAY';
  } else if (mode === 'pause') {
    panelTitle.textContent = 'PAUSED';
    panelSub.textContent = `Level ${level} · Score ${score} · Accuracy ${thrown ? Math.round(hits / thrown * 100) : 0}% (${hits}/${thrown})`;
    panelFine.textContent = 'The snowball war waits for no one. Well — except now.';
    primaryBtn.innerHTML = '▶&nbsp; RESUME';
  } else if (mode === 'gameover') {
    panelTitle.innerHTML = 'GREEN<span class="g">S</span> WIN';
    panelSub.textContent = 'Your reds have been crushed under a wave of snowballs.';
    const isBest = score > best;
    if (isBest) { best = score; store.set('snowcraft-best', String(best)); }
    panelStats.innerHTML = `<span>Score <span class="liveStats">${score}</span></span><span>·</span><span>Reached level <span class="liveStats">${level}</span></span><span>·</span><span>Best <span class="liveStats">${best}</span></span><span>·</span><span>Accuracy <span class="liveStats">${thrown ? Math.round(hits / thrown * 100) : 0}%</span></span><span>·</span><span>Best combo <span class="liveStats">x${Math.max(1, bestCombo)}</span></span>`;
    panelFine.textContent = isBest ? 'New best score! The greens are already gloating.' : `Best score: ${best}. Rematch?`;
    const challengeUrl = `${location.href.split(/[?#]/)[0]}?level=${level}&seed=${runSeed}&score=${score}`;
    scoreShare.href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(`I scored ${score} on SnowCraft (level ${level}, accuracy ${thrown ? Math.round(hits / thrown * 100) : 0}%) — beat that:`)}&url=${encodeURIComponent(challengeUrl)}`;
    primaryBtn.innerHTML = '▶&nbsp; PLAY AGAIN';
  }
}
function hideOverlay() { overlay.hidden = true; }
function gameOver() {
  phase = 'gameover';
  cancelCharger();
  sfx.lose();
  announce(`The green team wins. Score ${score}, reached level ${level}.`);
  showOverlay('gameover');
  updateHud(true);
}
function startGame(fromLevel) {
  ensureAudio();
  paused = false;
  score = 0; thrown = 0; hits = 0; combo = 0; bestCombo = 0;
  runSeed = seedParam !== null ? seedParam : (Math.random() * 4294967295) >>> 0;
  spawnLevel(fromLevel || startLevel);
  phase = 'play';
  hideOverlay();
  banner(`Level ${level}`, `${greensForLevel(level)} greens incoming`);
  announce(`Level ${level}. ${greensForLevel(level)} green kids. Grab a red kid to start.`);
  canvas.focus({ preventScroll: true });
}
function setPaused(p) {
  if (phase !== 'play' && phase !== 'levelclear' && p) return;
  paused = p;
  if (p) { showOverlay('pause'); }
  else hideOverlay();
  pauseBtn.textContent = p ? 'Resume' : 'Pause';
  pauseBtn.setAttribute('aria-pressed', String(p));
}

/* ---------------- input ---------------- */
function toVirtual(e) {
  const r = canvas.getBoundingClientRect();
  if (rotated) {
    // inverse of the draw rotation: screen x <- virtual y, screen y <- virtual x
    const f = W / r.height;
    const sx = e.clientX - (r.left + r.width / 2);
    const sy = e.clientY - (r.top + r.height / 2);
    return { x: W / 2 + sy * f, y: H / 2 - sx * f };
  }
  return {
    x: (e.clientX - r.left) * (W / r.width),
    y: (e.clientY - r.top) * (H / r.height),
  };
}
function kidAt(x, y, team, maxR) {
  let bestK = null, bd = maxR;
  for (const k of kids) {
    if (k.team !== team || k.hp <= 0) continue;
    const d = dist(x, y, k.x, k.y - 20);
    if (d < bd) { bd = d; bestK = k; }
  }
  return bestK;
}
const grabbable = (k) => k && k.hp > 0 && !['hit', 'daze', 'dead', 'toss'].includes(k.state);

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  ensureAudio();
  canvas.focus({ preventScroll: true });
  const p = toVirtual(e);
  pointer.x = p.x; pointer.y = p.y;
  if (phase === 'attract') { startGame(); return; }
  if (phase !== 'play' || paused) return;
  if (e.button === 2) { cancelCharger(); return; }
  if (pointer.down) {
    // A second finger tapping a green locks it as the throw target.
    if (e.pointerType === 'touch') {
      const g = kidAt(p.x, p.y, 'green', 66);
      if (g) { aimLock = g; sfx.pluck(); }
    }
    return;
  }
  const k = kidAt(p.x, p.y, 'red', isTouch ? 62 : 52);
  if (grabbable(k)) {
    pointer.down = true; pointer.id = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    grabbed = k; kbSelected = k;
    // On touch, ride the kid a little above the finger so they stay visible.
    grabOffset.x = k.x - p.x;
    grabOffset.y = k.y - p.y - (isTouch ? 34 : 0);
    charger = { kid: k, t: 0, startX: k.x, startY: k.y };
    k.state = 'cock'; k.powerFrac = 0;
    sfx.pluck();
  }
});
canvas.addEventListener('pointermove', (e) => {
  const p = toVirtual(e);
  pointer.x = p.x; pointer.y = p.y;
  if (phase === 'play' && !pointer.down && e.pointerType === 'mouse') {
    hoverKid = kidAt(p.x, p.y, 'red', 52);
    canvas.style.cursor = hoverKid ? 'pointer' : 'default';
  } else if (phase === 'play' && pointer.down && charger && e.pointerType === 'mouse') {
    // Pointing past your kid at a green while holding locks that target.
    const kid = charger.kid;
    if (dist(p.x, p.y, kid.x, kid.y) > 48) {
      const g = kidAt(p.x, p.y, 'green', 48);
      if (g) aimLock = g;
    }
  }
});
function endPointer(e) {
  // Single-pointer game: a second touch finger must not release the throw,
  // but a mouse/pen pointerup always does (ids can vary across webviews).
  if (e.pointerType === 'touch' && pointer.id !== null && e.pointerId !== pointer.id && pointer.down) return;
  pointer.down = false; pointer.id = null;
  if (charger && grabbed) releaseCharger();
}
canvas.addEventListener('pointerup', endPointer);
window.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', (e) => { pointer.down = false; pointer.id = null; cancelCharger(); });
canvas.addEventListener('pointerleave', () => { if (!pointer.down) hoverKid = null; });

function selectKbKid(idx) {
  const reds = kids.filter(k => k.team === 'red' && k.hp > 0);
  if (!reds.length) return;
  kbSelected = reds[idx % reds.length];
  sfx.pluck();
}
window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key) && document.activeElement === canvas) e.preventDefault();
  if (key === 'p' && (phase === 'play')) { setPaused(!paused); return; }
  if (paused) return;
  if (['1', '2', '3'].includes(key)) { if (phase === 'play') selectKbKid(parseInt(key, 10) - 1); return; }
  if (key === 'tab') {
    if (phase === 'play' && document.activeElement === canvas) {
      e.preventDefault();
      const reds = kids.filter(k => k.team === 'red' && k.hp > 0);
      if (reds.length) selectKbKid((reds.indexOf(kbSelected) + 1) % reds.length);
    }
    return;
  }
  if ((key === 'q' || key === 'e') && phase === 'play') {
    const from = (charger && charger.kid) || kbSelected;
    const greens = kids.filter(k => k.team === 'green' && k.hp > 0)
      .sort((a, b) => dist(from ? from.x : W / 2, from ? from.y : H / 2, a.x, a.y) - dist(from ? from.x : W / 2, from ? from.y : H / 2, b.x, b.y));
    if (greens.length) {
      const idx = aimLock ? greens.indexOf(aimLock) : -1;
      aimLock = greens[(idx + (key === 'e' ? 1 : greens.length - 1)) % greens.length];
      sfx.pluck();
    }
    return;
  }
  if (key === 'escape') { cancelCharger(); if (kbSelected) kbSelected.state = kbSelected.state === 'cock' ? 'ready' : kbSelected.state; return; }
  keys.add(key);
  if (key === ' ' && phase === 'play' && !charger) {
    if (!kbSelected || kbSelected.hp <= 0) selectKbKid(0);
    if (grabbable(kbSelected)) {
      charger = { kid: kbSelected, t: 0, startX: kbSelected.x, startY: kbSelected.y };
      kbSelected.state = 'cock'; kbSelected.powerFrac = 0;
    }
  }
});
window.addEventListener('keyup', (e) => {
  const key = e.key.toLowerCase();
  keys.delete(key);
  if (key === ' ' && charger && !pointer.down) releaseCharger();
});
window.addEventListener('blur', () => { keys.clear(); if (phase === 'play' && !paused) setPaused(true); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && phase === 'play' && !paused) setPaused(true);
});

/* ---------------- buttons ---------------- */
function syncSoundBtn() {
  soundBtn.textContent = muted ? 'Sound: Off' : 'Sound: On';
  soundBtn.setAttribute('aria-pressed', String(muted));
}
soundBtn.addEventListener('click', () => {
  ensureAudio();
  muted = !muted;
  store.set('snowcraft-muted', muted ? '1' : '0');
  if (masterGain) masterGain.gain.value = muted ? 0 : 0.85;
  syncSoundBtn();
  if (!muted) sfx.pluck();
});
pauseBtn.addEventListener('click', () => {
  ensureAudio();
  if (phase === 'play' || phase === 'levelclear') setPaused(!paused);
});
fullBtn.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await stageWrap.requestFullscreen();
  } catch (err) { hintEl.textContent = 'Full screen is not available in this browser view.'; }
  setTimeout(fit, 60);
});
restartBtn.addEventListener('click', () => { startGame(1); });
primaryBtn.addEventListener('click', () => {
  ensureAudio();
  if (overlayMode === 'pause') setPaused(false);
  else startGame(overlayMode === 'gameover' ? 1 : startLevel);
});
// Tapping the dimmed field outside the panel does the same as the big button.
overlay.addEventListener('pointerdown', (e) => {
  if (e.target !== overlay) return;
  ensureAudio();
  if (overlayMode === 'pause') setPaused(false);
  else if (overlayMode !== 'gameover') startGame(startLevel);
});
shareBtn.href = `https://twitter.com/intent/tweet?text=${encodeURIComponent('SnowCraft (1999) — drag, hold, release to throw. Play it here:')}&url=${encodeURIComponent(location.href.split('#')[0])}`;

/* ---------------- sizing & main loop ---------------- */
function fit() {
  const r = canvas.getBoundingClientRect();
  if (r.width < 10 || r.height < 10) return;
  rotated = portraitQuery.matches;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
}
if (portraitQuery.addEventListener) portraitQuery.addEventListener('change', () => setTimeout(fit, 30));
new ResizeObserver(() => fit()).observe(canvas);
window.addEventListener('resize', fit);
document.addEventListener('fullscreenchange', () => setTimeout(fit, 60));

for (let i = 0; i < 85; i++) {
  flakes.push({ x: rand(0, W), y: rand(0, H), r: rand(1.2, 3.2), spd: rand(14, 42), ph: rand(0, 9) });
}
if (reduceMotion) flakes = flakes.slice(0, 22);

syncSoundBtn();
spawnLevel(1);
if (params.get('level')) level = startLevel, spawnLevel(startLevel);
phase = 'attract';
fit();
showOverlay('start');
updateHint();

let lastTs = performance.now();
function frame(ts) {
  requestAnimationFrame(frame);
  let dt = (ts - lastTs) / 1000;
  lastTs = ts;
  if (dt > 0.05) dt = 0.05;
  if (dt < 0) dt = 0;
  if (hitStop > 0) { hitStop -= dt; dt *= 0.08; } // brief freeze on hit/KO for punch
  if (!paused && phase !== 'gameover') update(dt);
  else if (phase === 'gameover') {
    // keep the field gently alive behind the panel
    time += dt;
    for (const k of kids) if (k.hp > 0 && k.state === 'yea') { /* hop handled in draw via time */ }
    for (const f of floats) f.t += dt;
  }
  draw();
}
requestAnimationFrame(frame);

/* hooks for automated checks */
window.__snowcraft = {
  getState: () => ({
    phase, paused, level, score, seed: runSeed, rotated,
    thrown, hits, combo, bestCombo,
    reds: alive('red').length, greens: alive('green').length,
    balls: balls.length, grabbing: grabbed ? 1 : 0, lock: aimLock ? 1 : 0, charging: charger ? clamp(charger.t / CHARGE_TIME, 0, 1) : 0,
  }),
  startGame, spawnLevel: (n) => { spawnLevel(n); phase = 'play'; hideOverlay(); },
  kids: () => kids.map(k => ({ team: k.team, x: Math.round(k.x), y: Math.round(k.y), hp: k.hp, state: k.state })),
  // Test hook: apply one hit to the n-th kid of a team (used by automated checks).
  hurt: (team, idx = 0) => {
    const list = kids.filter(k => k.team === team);
    const v = list[idx];
    if (v && v.hp > 0) hitKid(v, { tx: v.x, ty: v.y, team: team === 'red' ? 'green' : 'red', power: 0.5 });
    return v ? v.hp : -1;
  },
};
})();
