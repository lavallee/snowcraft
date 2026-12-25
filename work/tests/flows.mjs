import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9336', '--window-size=1280,900', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function getWs() {
  for (let i = 0; i < 40; i++) {
    try { const l = await (await fetch('http://127.0.0.1:9336/json/list')).json(); const p = l.find(t => t.type === 'page'); if (p) return p.webSocketDebuggerUrl; } catch {}
    await sleep(250);
  } throw new Error('no devtools');
}
const ws = new WebSocket(await getWs());
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map(); const problems = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') problems.push(JSON.stringify(m.params).slice(0, 500));
  if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) problems.push(m.params.type + ': ' + (m.params.args || []).map(a => a.value || a.description || '').join(' '));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push('log: ' + m.params.entry.text);
};
const send = (method, params = {}) => new Promise(r => { const mid = ++id; pending.set(mid, r); ws.send(JSON.stringify({ id: mid, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true }); if (r.result?.exceptionDetails) problems.push('eval: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
async function shot(name) { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`/tmp/snowcraft-shots/${name}`, Buffer.from(r.result.data, 'base64')); console.log('shot', name); }
const state = () => ev(`window.__snowcraft.getState()`);
const check = (label, cond, extra='') => console.log(`${cond ? 'PASS' : 'FAIL'} ${label} ${extra}`);
try {
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Page.navigate', { url: 'http://localhost:8123/index.html' });
  await sleep(1500);
  // --- Level clear flow ---
  await ev(`window.__snowcraft.startGame(1)`);
  await sleep(300);
  for (let g = 0; g < 3; g++) for (let h = 0; h < 3; h++) await ev(`window.__snowcraft.hurt('green', ${g})`);
  await sleep(200);
  let s = await state();
  check('levelclear phase after wiping greens', s.phase === 'levelclear', JSON.stringify(s));
  check('levelclear bonus applied (combo scoring: hits total 3900 + 1000 = 4900)', s.score === 4900, `score=${s.score}`);
  await shot('flow-levelclear.png');
  for (let i = 0; i < 16; i++) { await sleep(400); s = await state(); if (s.phase === 'play' && s.level === 2) break; }
  check('advanced to level 2 with 5 greens', s.phase === 'play' && s.level === 2 && s.greens === 5, JSON.stringify(s));
  // --- Pause / resume ---
  await ev(`document.getElementById('pauseBtn').click()`);
  await sleep(200);
  s = await state();
  const pausedText = await ev(`document.getElementById('panelTitle').textContent`);
  check('pause shows overlay', s.paused === true && pausedText === 'PAUSED', JSON.stringify(s) + ' ' + pausedText);
  await ev(`document.getElementById('primaryBtn').click()`);
  await sleep(200);
  s = await state();
  check('resume hides overlay', s.paused === false, JSON.stringify(s));
  // --- Sound toggle ---
  const before = await ev(`document.getElementById('soundBtn').textContent`);
  await ev(`document.getElementById('soundBtn').click()`);
  const after = await ev(`document.getElementById('soundBtn').textContent`);
  check('sound toggles', before !== after, `${before} -> ${after}`);
  await ev(`document.getElementById('soundBtn').click()`);
  // --- Game over flow ---
  for (let r = 0; r < 3; r++) for (let h = 0; h < 3; h++) await ev(`window.__snowcraft.hurt('red', ${r})`);
  for (let i = 0; i < 14; i++) { await sleep(400); s = await state(); if (s.phase === 'gameover') break; }
  s = await state();
  const goText = await ev(`document.getElementById('panelTitle').textContent + ' | ' + document.getElementById('panelStats').textContent`);
  check('gameover phase + panel', s.phase === 'gameover' && goText.includes('WIN'), JSON.stringify(s) + ' ' + goText);
  await shot('flow-gameover.png');
  // Play again resets.
  await ev(`document.getElementById('primaryBtn').click()`);
  await sleep(300);
  s = await state();
  check('play again resets to level 1 score 0', s.phase === 'play' && s.level === 1 && s.score === 0, JSON.stringify(s));
  // --- ?level=5 deep link ---
  await send('Page.navigate', { url: 'http://localhost:8123/index.html?level=5' });
  await sleep(1200);
  await ev(`document.getElementById('primaryBtn').click()`);
  await sleep(300);
  s = await state();
  check('?level=5 starts at level 5 with 12 greens', s.level === 5 && s.greens === 12, JSON.stringify(s));
  await shot('flow-level5.png');
  // --- Restart button ---
  await ev(`document.getElementById('restartBtn').click()`);
  await sleep(300);
  s = await state();
  check('restart returns to level 1', s.phase === 'play' && s.level === 1 && s.greens === 3, JSON.stringify(s));
  // --- Drop throw (tap) and Esc cancel ---
  const pt = await ev(`(() => { const kids = window.__snowcraft.kids(); const red = kids.find(k=>k.team==='red'); const c = document.getElementById('game').getBoundingClientRect(); return { x: c.x + red.x/960*c.width, y: c.y + (red.y-20)/600*c.height }; })()`);
  const mv = (type, x, y, buttons=0) => send('Input.dispatchMouseEvent', { type, x, y, button: buttons?'left':'none', buttons, clickCount: type==='mousePressed'?1:0 });
  await mv('mouseMoved', pt.x, pt.y); await mv('mousePressed', pt.x, pt.y, 1); await sleep(120);
  await mv('mouseReleased', pt.x, pt.y, 0); await sleep(900);
  s = await state();
  check('tap-release drops snowball locally (no crash, ball landed)', s.balls === 0 && s.phase === 'play', JSON.stringify(s));
  await mv('mousePressed', pt.x, pt.y, 1); await sleep(300);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await sleep(150);
  s = await state();
  check('Esc cancels charge', s.charging === 0, JSON.stringify(s));
  await mv('mouseReleased', pt.x, pt.y, 0);
  console.log('PAGE PROBLEMS:', problems.length ? problems.join('\n') : 'none');
} finally { try { ws.close(); } catch {} chrome.kill('SIGKILL'); }
console.log('DONE4');
