import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=9333', '--window-size=1280,900',
  '--autoplay-policy=no-user-gesture-required', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function getWs() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch('http://127.0.0.1:9333/json/list');
      const list = await res.json();
      const page = list.find(t => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(250);
  }
  throw new Error('no devtools');
}
const wsUrl = await getWs();
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map(); const events = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  else events.push(msg);
};
const send = (method, params = {}) => new Promise((resolve) => {
  const mid = ++id; pending.set(mid, resolve);
  ws.send(JSON.stringify({ id: mid, method, params }));
});
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) console.log('EVAL ERROR', JSON.stringify(r.result.exceptionDetails, null, 1).slice(0, 1200));
  return r.result?.result?.value;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  if (r.result?.data) writeFileSync(`/tmp/snowcraft-shots/${name}`, Buffer.from(r.result.data, 'base64'));
  console.log('shot', name);
}
const mouse = (type, x, y, button = 'left', buttons = 0) =>
  send('Input.dispatchMouseEvent', { type, x, y, button, buttons, clickCount: type === 'mousePressed' ? 1 : 0 });

try {
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Page.navigate', { url: 'http://localhost:8123/index.html' });
  await sleep(2500);
  console.log('ATTRACT STATE', JSON.stringify(await evalJs(`window.__snowcraft.getState()`)));
  console.log('KIDS', JSON.stringify(await evalJs(`window.__snowcraft.kids()`)));
  console.log('CANVAS', JSON.stringify(await evalJs(`(() => { const c = document.getElementById('game'); const r = c.getBoundingClientRect(); return {cw:c.width, ch:c.height, rectW:r.width, rectH:r.height}; })()`)));
  await shot('cdp-attract.png');

  // Start the game through the real Play button.
  await evalJs(`document.getElementById('primaryBtn').click()`);
  await sleep(700);
  console.log('PLAY STATE', JSON.stringify(await evalJs(`window.__snowcraft.getState()`)));

  // Find a red kid and convert virtual -> client coords.
  const target = await evalJs(`(() => {
    const s = window.__snowcraft;
    const kids = s.kids();
    const red = kids.find(k => k.team === 'red');
    const c = document.getElementById('game').getBoundingClientRect();
    return { red, green: kids.find(k => k.team === 'green'), rect: {x:c.x, y:c.y, w:c.width, h:c.height} };
  })()`);
  console.log('TARGET', JSON.stringify(target));
  const toClient = (vx, vy) => ({
    x: target.rect.x + (vx / 960) * target.rect.w,
    y: target.rect.y + (vy / 600) * target.rect.h,
  });
  const rp = toClient(target.red.x, target.red.y - 20);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rp.x, y: rp.y });
  await sleep(150);
  await mouse('mousePressed', rp.x, rp.y, 'left', 1);
  await sleep(250);
  // Drag the kid up-left a bit while the charge builds.
  const rp2 = toClient(target.red.x - 70, target.red.y - 60);
  await mouse('mouseMoved', rp2.x, rp2.y, 'left', 1);
  await sleep(650);
  console.log('CHARGING STATE', JSON.stringify(await evalJs(`window.__snowcraft.getState()`)));
  await shot('cdp-charging.png');
  await mouse('mouseReleased', rp2.x, rp2.y, 'left', 0);
  await sleep(450);
  console.log('AFTER RELEASE', JSON.stringify(await evalJs(`window.__snowcraft.getState()`)));
  await shot('cdp-thrown.png');
  await sleep(1600);
  console.log('AFTER LANDING', JSON.stringify(await evalJs(`window.__snowcraft.getState()`)));
  console.log('KIDS AFTER', JSON.stringify(await evalJs(`window.__snowcraft.kids()`)));
  await shot('cdp-after.png');

  // Keyboard: hold Space to throw with kid 2.
  await evalJs(`document.getElementById('game').focus()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: '2', code: 'Digit2' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: '2', code: 'Digit2' });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space' });
  await sleep(700);
  console.log('KB CHARGING', JSON.stringify(await evalJs(`window.__snowcraft.getState()`)));
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space' });
  await sleep(1200);
  console.log('KB AFTER', JSON.stringify(await evalJs(`window.__snowcraft.getState()`)));

  // Let the demo/play run a while and confirm greens throw back (red HP loss or balls seen by sampling).
  let sawBall = false, redHpMin = 3;
  for (let i = 0; i < 14; i++) {
    await sleep(500);
    const st = await evalJs(`window.__snowcraft.getState()`);
    if (st && st.balls > 0) sawBall = true;
    const ks = await evalJs(`window.__snowcraft.kids()`);
    for (const k of ks || []) if (k.team === 'red') redHpMin = Math.min(redHpMin, k.hp);
    if (st && (st.phase === 'gameover')) break;
  }
  console.log('SOAK', JSON.stringify({ sawBall, redHpMin, state: await evalJs(`window.__snowcraft.getState()`) }));
  await shot('cdp-soak.png');

  // Phone emulation screenshot of gameplay.
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(600);
  await evalJs(`window.__snowcraft.startGame(3)`);
  await sleep(900);
  console.log('PHONE L3', JSON.stringify(await evalJs(`window.__snowcraft.getState()`)),
    'kids:', JSON.stringify(await evalJs(`window.__snowcraft.kids().length`)));
  await shot('cdp-phone.png');
  await send('Emulation.clearDeviceMetricsOverride');

  const errs = events.filter(e => e.method === 'Runtime.exceptionThrown' || e.method === 'Log.entryAdded');
  console.log('PAGE ERRORS', JSON.stringify(errs, null, 1).slice(0, 3000) || 'none');
} finally {
  try { ws.close(); } catch {}
  chrome.kill('SIGKILL');
}
console.log('DONE');
