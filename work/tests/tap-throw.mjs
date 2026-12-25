import { spawn } from 'node:child_process';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9337', '--window-size=1280,900', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function getWs() { for (let i=0;i<40;i++){ try{ const l=await (await fetch('http://127.0.0.1:9337/json/list')).json(); const p=l.find(t=>t.type==='page'); if(p) return p.webSocketDebuggerUrl;}catch{} await sleep(250);} throw new Error('no'); }
const ws = new WebSocket(await getWs()); await new Promise((a,b)=>{ws.onopen=a;ws.onerror=b;});
let id=0; const pend=new Map(); const probs=[];
ws.onmessage=ev=>{const m=JSON.parse(ev.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);} if(m.method==='Runtime.exceptionThrown') probs.push(JSON.stringify(m.params).slice(0,300));};
const send=(method,params={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method,params}));});
const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true}); if(r.result?.exceptionDetails) probs.push(JSON.stringify(r.result.exceptionDetails).slice(0,300)); return r.result?.result?.value;};
const state=()=>ev(`window.__snowcraft.getState()`);
const redPt=()=>ev(`(() => { const kids=window.__snowcraft.kids(); const red=kids.find(k=>k.team==='red'); const c=document.getElementById('game').getBoundingClientRect(); return {x:c.x+red.x/960*c.width, y:c.y+(red.y-20)/600*c.height}; })()`);
const mv=(type,x,y,buttons=0)=>send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons,clickCount:type==='mousePressed'?1:0});
try{
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate',{url:'http://localhost:8123/index.html'});
  await sleep(1300);
  await ev(`window.__snowcraft.startGame(1)`);
  await sleep(300);
  // Quick tap (<69ms charge) -> drop at feet, throw released cleanly.
  let pt=await redPt();
  await mv('mouseMoved',pt.x,pt.y); await mv('mousePressed',pt.x,pt.y,1);
  await sleep(25);
  await mv('mouseReleased',pt.x,pt.y,0);
  await sleep(350);
  let s=await state();
  console.log('TAP DROP', JSON.stringify(s), (s.grabbing===0 && s.charging===0)?'PASS released cleanly':'FAIL still held');
  await sleep(700);
  s=await state();
  console.log('TAP LANDED', JSON.stringify(s));
  // Normal hold -> throw.
  pt=await redPt();
  await mv('mouseMoved',pt.x,pt.y); await mv('mousePressed',pt.x,pt.y,1);
  await sleep(500);
  await mv('mouseReleased',pt.x,pt.y,0);
  await sleep(300);
  s=await state();
  console.log('HOLD THROW', JSON.stringify(s), (s.balls>=1 && s.grabbing===0)?'PASS ball in flight, released':'FAIL');
  await sleep(1400);
  s=await state();
  console.log('HOLD LANDED', JSON.stringify(s));
  console.log('PROBLEMS', probs.length?probs.join('\n'):'none');
} finally { try{ws.close();}catch{} chrome.kill('SIGKILL'); }
console.log('DONE5');
