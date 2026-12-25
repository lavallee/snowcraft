import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9339', '--window-size=1280,900', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function getWs() { for (let i=0;i<40;i++){ try{ const l=await (await fetch('http://127.0.0.1:9339/json/list')).json(); const p=l.find(t=>t.type==='page'); if(p) return p.webSocketDebuggerUrl;}catch{} await sleep(250);} throw new Error('no'); }
const ws = new WebSocket(await getWs()); await new Promise((a,b)=>{ws.onopen=a;ws.onerror=b;});
let id=0; const pend=new Map(); const probs=[];
ws.onmessage=ev=>{const m=JSON.parse(ev.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);} if(m.method==='Runtime.exceptionThrown') probs.push(JSON.stringify(m.params).slice(0,300));};
const send=(method,params={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method,params}));});
const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true}); if(r.result?.exceptionDetails) probs.push(JSON.stringify(r.result.exceptionDetails).slice(0,300)); return r.result?.result?.value;};
const state=()=>ev(`window.__snowcraft && window.__snowcraft.getState()`);
try{
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.navigate',{url:'https://lavallee.github.io/snowcraft/'});
  await sleep(2200);
  console.log('LIVE ATTRACT', JSON.stringify(await state()));
  const btn = await ev(`(() => { const r=document.getElementById('primaryBtn').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
  const touch=(type,points)=>send('Input.dispatchTouchEvent',{type,touchPoints:points});
  await touch('touchStart',[{x:btn.x,y:btn.y,id:0}]); await sleep(120); await touch('touchEnd',[]);
  await sleep(500);
  console.log('LIVE PLAYING', JSON.stringify(await state()));
  const pt = await ev(`(() => { const kids=window.__snowcraft.kids(); const red=kids.find(k=>k.team==='red'); const c=document.getElementById('game').getBoundingClientRect(); const rot=window.__snowcraft.getState().rotated; return rot ? { x: c.left + c.width/2 + (300-(red.y-20))*(c.height/960), y: c.top + c.height/2 + (red.x-480)*(c.height/960) } : { x: c.x+red.x/960*c.width, y: c.y+(red.y-20)/600*c.height }; })()`);
  await touch('touchStart',[{x:pt.x,y:pt.y,id:1}]); await sleep(250);
  await touch('touchMove',[{x:pt.x-24,y:pt.y-34,id:1}]); await sleep(650);
  console.log('LIVE CHARGING', JSON.stringify(await state()));
  const r=await send('Page.captureScreenshot',{format:'png'}); writeFileSync('/tmp/snowcraft-shots/live-phone.png',Buffer.from(r.result.data,'base64'));
  await touch('touchEnd',[]); await sleep(400);
  const s=await state();
  console.log('LIVE THROWN', JSON.stringify(s), (s.balls>=1?'PASS ball in flight on prod URL':'FAIL'));
  console.log('PROBLEMS', probs.length?probs.join('\n'):'none');
} finally { try{ws.close();}catch{} chrome.kill('SIGKILL'); }
console.log('LIVE DONE');
