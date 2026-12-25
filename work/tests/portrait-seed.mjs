import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9340', '--window-size=1280,900', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function getWs() { for (let i=0;i<40;i++){ try{ const l=await (await fetch('http://127.0.0.1:9340/json/list')).json(); const p=l.find(t=>t.type==='page'); if(p) return p.webSocketDebuggerUrl;}catch{} await sleep(250);} throw new Error('no'); }
const ws = new WebSocket(await getWs()); await new Promise((a,b)=>{ws.onopen=a;ws.onerror=b;});
let id=0; const pend=new Map(); const probs=[];
ws.onmessage=ev=>{const m=JSON.parse(ev.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);} if(m.method==='Runtime.exceptionThrown') probs.push(JSON.stringify(m.params).slice(0,300));};
const send=(method,params={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method,params}));});
const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true}); if(r.result?.exceptionDetails) probs.push(JSON.stringify(r.result.exceptionDetails).slice(0,300)); return r.result?.result?.value;};
const state=()=>ev(`window.__snowcraft.getState()`);
const check=(label,cond,extra='')=>console.log(`${cond?'PASS':'FAIL'} ${label} ${extra}`);
// Forward-map logical -> client for the CURRENT orientation (handles portrait rotation).
const clientPt=()=>ev(`(() => {
  const kids = window.__snowcraft.kids();
  const r = document.getElementById('game').getBoundingClientRect();
  const st = window.__snowcraft.getState();
  const map = (vx, vy) => st.rotated
    ? { x: r.left + r.width/2 + (300 - vy) * (r.height/960), y: r.top + r.height/2 + (vx - 480) * (r.height/960) }
    : { x: r.left + vx/960*r.width, y: r.top + vy/600*r.height };
  const red = kids.find(k=>k.team==='red'), green = kids.find(k=>k.team==='green');
  return { redPt: map(red.x, red.y-20), greenPt: map(green.x, green.y-20), state: st };
})()`);
try{
  await send('Page.enable'); await send('Runtime.enable');
  // --- Seed determinism (desktop) ---
  await send('Page.navigate',{url:'http://localhost:8123/index.html?seed=42'});
  await sleep(1400);
  const snap = () => ev(`window.__snowcraft.spawnLevel(2), window.__snowcraft.kids().map(k=>k.x+','+k.y).join(';')`);
  const run1 = await snap();
  const run2 = await snap();
  check('seed=42 level 2 layout deterministic', run1 === run2, run1.slice(0,60));
  await send('Page.navigate',{url:'http://localhost:8123/index.html?seed=43'});
  await sleep(1200);
  const run3 = await snap();
  check('seed=43 layout differs', run3 !== run1);
  // --- Portrait touch: rotated mapping grab + charge + second-finger lock + throw ---
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.navigate',{url:'http://localhost:8123/index.html?seed=7'});
  await sleep(1800);
  let s = await state();
  check('portrait mode rotated', s.rotated === true, JSON.stringify(s));
  const btn = await ev(`(() => { const r=document.getElementById('primaryBtn').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
  const touch=(type,points)=>send('Input.dispatchTouchEvent',{type,touchPoints:points});
  await touch('touchStart',[{x:btn.x,y:btn.y,id:0}]); await sleep(110); await touch('touchEnd',[]);
  await sleep(500);
  let pts = await clientPt();
  console.log('PORTRAIT PTS', JSON.stringify(pts));
  await touch('touchStart',[{x:pts.redPt.x,y:pts.redPt.y,id:1}]);
  await sleep(300);
  s = await state();
  check('portrait touch grabs red (rotated mapping)', s.grabbing === 1, JSON.stringify(s));
  // second finger taps first green -> lock
  pts = await clientPt();
  await touch('touchStart',[{x:pts.redPt.x,y:pts.redPt.y,id:1},{x:pts.greenPt.x,y:pts.greenPt.y,id:2}]);
  await sleep(250);
  s = await state();
  check('second-finger tap locks target', s.lock === 1, JSON.stringify(s));
  await touch('touchMove',[{x:pts.redPt.x-18,y:pts.redPt.y-24,id:1},{x:pts.greenPt.x,y:pts.greenPt.y,id:2}]);
  await sleep(450);
  s = await state();
  check('portrait charging', s.charging > 0.15, JSON.stringify(s));
  const r=await send('Page.captureScreenshot',{format:'png'}); writeFileSync('/tmp/snowcraft-shots/v3-phone-charging.png',Buffer.from(r.result.data,'base64'));
  await touch('touchEnd',[]);
  await sleep(400);
  s = await state();
  check('portrait throw released with ball in flight', s.balls >= 1 && s.grabbing === 0, JSON.stringify(s));
  await send('Emulation.clearDeviceMetricsOverride');
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  console.log('PROBLEMS', probs.length?probs.join('\n'):'none');
} finally { try{ws.close();}catch{} chrome.kill('SIGKILL'); }
console.log('DONE6');
