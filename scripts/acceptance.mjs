import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, stat, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT=fileURLToPath(new URL('../',import.meta.url));
const DIST=join(ROOT,'dist'),OUT=join(ROOT,'acceptance');
if(!existsSync(join(DIST,'index.html')))throw new Error('Run npm run build first');
await mkdir(OUT,{recursive:true});
const mode=process.argv[2]||'all';
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary'};
const server=createServer(async(req,res)=>{try{const path=req.url.split('?')[0];const raw=path==='/'?'/index.html':path;const file=resolve(DIST,'.'+decodeURIComponent(raw));if(file!==DIST&&!file.startsWith(DIST+sep)){res.writeHead(403).end();return;}const body=await readFile(file);res.writeHead(200,{'content-type':mime[extname(file)]||'application/octet-stream'});res.end(body);}catch{res.writeHead(404).end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({headless:true});
const errors=[];
const assert=(value,message)=>{if(!value)throw new Error(message);};
const debug=page=>page.evaluate(()=>window.__raceDebug());
const advance=(page,frames,target,render=false)=>page.evaluate(({frames,target,render})=>window.__raceAdvance(frames,target,render),{frames,target,render});
const save=async(name,data)=>{await writeFile(join(OUT,name),JSON.stringify(data,null,2));};
const shot=async(page,name,state)=>{await advance(page,0,undefined,true);await page.screenshot({path:join(OUT,name),timeout:45000});return {file:name,time:state.time,s:state.playerS,kmh:state.speedKmh,lap:state.lap,place:state.place};};
async function pageAt(viewport,query){
 const page=await browser.newPage({viewport,deviceScaleFactor:1,hasTouch:true,isMobile:true});
 page.setDefaultTimeout(45000);
 page.on('pageerror',error=>errors.push(String(error)));
 page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
 page.on('response',response=>{if(response.status()>=400)errors.push(`${response.status()} ${response.url()}`);});
 await page.goto(`http://127.0.0.1:${server.address().port}/?${query}`,{waitUntil:'networkidle'});
 await page.waitForFunction(()=>window.__GAME_READY__===true);
 return page;
}
async function start(page){
 await page.getByRole('button',{name:/Играть/}).click();
 await page.waitForFunction(()=>window.__raceDebug()?.phase==='running');
 await advance(page,0);
 const state=await debug(page);
 if(state.countdown>0)await advance(page,Math.ceil(state.countdown*60));
}
function clamp(x){return Math.max(-4.2,Math.min(4.2,x));}
function targetFor(state,strategy){
 if(strategy==='clean')return 0;
 const player=state.racers.find(car=>car.id==='rose');
 if(strategy==='avoid'){
  const gift=state.gifts.filter(item=>!item.claimedBy&&item.s>player.s+2&&item.s<player.s+82).sort((a,b)=>a.s-b.s)[0];
  return gift?(gift.x>=0?-3.5:3.5):0;
 }
 const vehicles=[...state.racers,...state.traffic];
 const ahead=vehicles.filter(car=>car.id!==player.id&&car.s>player.s&&car.s-player.s<24&&Math.abs(car.x-player.x)<1.9).sort((a,b)=>a.s-b.s)[0];
 if(ahead){
  const candidates=[-3.7,-2.1,0,2.1,3.7];
  return candidates.map(x=>({x,cost:Math.abs(x-player.x)*.16+vehicles.filter(car=>car.id!==player.id&&car.s>player.s-3&&car.s<player.s+20&&Math.abs(car.x-x)<1.5).length*8+(Math.abs(x-ahead.x)<1.7?10:0)})).sort((a,b)=>a.cost-b.cost)[0].x;
 }
 const gift=state.gifts.filter(item=>!item.claimedBy&&item.s>player.s+3&&item.s<player.s+75).sort((a,b)=>a.s-b.s)[0];
 return gift?gift.x:0;
}
async function cleanRun(){
 const page=await pageAt({width:390,height:844},'verify=clean&seed=812');
 const frames=[];await start(page);
 frames.push(await shot(page,'clean-000-start.png',await debug(page)));
 const wanted=[2,5,11.5,15];let index=0;
 for(let n=0;n<8000&&(await debug(page)).phase==='running';){
  const before=await debug(page);
  const chunk=index<wanted.length?Math.min(30,Math.max(1,Math.ceil((wanted[index]-before.time)*60-1e-7))):30;
  await advance(page,chunk,undefined,false);n+=chunk;
  const state=await debug(page);
  while(index<wanted.length&&state.time+1e-9>=wanted[index]){frames.push(await shot(page,`clean-${String(wanted[index]).replace('.','_')}-seconds.png`,state));index++;}
 }
 const final=await debug(page);assert(final.finishResult,'Clean race did not finish');
 frames.push(await shot(page,'clean-finish.png',final));
 assert(final.racers.length===1&&final.traffic.length===0&&final.gifts.length===0,'Clean mode is not isolated');
 const cadence=[];
 for(const hz of [30,60,120]){
  await page.getByRole('button',{name:'Повторить раскладку'}).click();await page.waitForFunction(()=>window.__raceDebug()?.phase==='running');
  const result=await page.evaluate(hz=>{
   let tick=0;
   for(let n=0;n<8000&&window.__raceDebug().phase==='running';n++){
    const frames=hz===120?(tick++%2):hz===30?2:1;
    window.__raceAdvance(frames,undefined,false);
   }
   return window.__raceAdvance(0,undefined,true);
  },hz);
  cadence.push({hz,time:result.finishResult?.time,s:result.playerS,kmh:result.speedKmh});
 }
 assert(Math.max(...cadence.map(row=>row.time))-Math.min(...cadence.map(row=>row.time))<=1/60,'Render cadence changed finish time');
 await save('clean-run.json',{seed:final.seed,finish:final.finishResult,cadence,frames,performance:final.performance});
 console.log('ACCEPTANCE clean',final.finishResult.time,cadence);
 await page.close();
}
async function gestureController(page,viewport){
 const cdp=await page.context().newCDPSession(page);let point=null;
 return {
  async target(value,state){
   const desired=clamp(value),delta=desired-state.playerTargetX;
   if(Math.abs(delta)<.015)return;
   let dx=delta/2.35*viewport.width*.2;
   if(Math.abs(dx)<3)return;
   if(!point||point.x+dx<18||point.x+dx>viewport.width-18){
    if(point)await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    point={x:viewport.width/2,y:viewport.height*.72};
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y,id:0}]});
    dx=delta/2.35*viewport.width*.2;
   }
   point.x+=dx;
   await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x,y:point.y,id:0}]});
  },
  async end(){if(point)await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});point=null;},
 };
}
async function fullRun(strategy,viewport,seed){
 const label=strategy==='avoid'?'zero-pickups':'fight';
 const page=await pageAt(viewport,`seed=${seed}`);const gestures=await gestureController(page,viewport);
 if(strategy==='fight'){await page.getByRole('button',{name:'Звук: выкл.'}).click();await page.waitForFunction(()=>window.__raceDebug()?.audio===true);}
 await start(page);
 const frames=[],avoidances=[],magnets=[];const avoided=new Set(),magnetLaps=new Set();let nextSequence=2,sequence=0,lastSeam=false;
 for(let tick=0;tick<200;tick++){
  let state=await debug(page);if(state.phase!=='running')break;
  const target=targetFor(state,strategy);await gestures.target(target,state);
  if(strategy==='avoid'){
   const gift=state.gifts.filter(item=>!item.claimedBy&&item.s>state.playerS&&item.s<state.playerS+32).sort((a,b)=>a.s-b.s)[0];
   if(gift&&!avoided.has(gift.id)){avoided.add(gift.id);avoidances.push({id:gift.id,giftX:gift.x,target,side:target<gift.x?'left':'right',time:state.time,s:state.playerS,claimedBy:gift.claimedBy});}
  }
  for(const action of state.magnets){
   if(action.owner==='rose'||action.target==='rose'||action.phase==='done')continue;
   const owner=state.racers.find(car=>car.id===action.owner),lap=owner?.s>=900?2:1;
   if(!magnetLaps.has(lap)){
    magnetLaps.add(lap);const file=`${label}-magnet-lap-${lap}.png`;
    const frame=await shot(page,file,state);magnets.push({action,traffic:state.traffic.find(car=>car.id===action.trafficId),frame});
   }
  }
  const nearSeam=state.playerS>884&&state.playerS<905;
  await advance(page,nearSeam?3:30);
  state=await debug(page);
  const milestone=state.playerS>=895&&state.playerS<900&&!lastSeam?'before-seam':state.playerS>=901&&state.playerS<905&&!lastSeam?'after-seam':null;
  if(milestone){frames.push(await shot(page,`${label}-${milestone}.png`,state));lastSeam=milestone==='after-seam';}
  if(state.time>=nextSequence){frames.push(await shot(page,`${label}-sequence-${String(++sequence).padStart(3,'0')}.png`,state));nextSequence+=2;}
  if(state.playerS>=280&&!frames.some(f=>f.file===`${label}-turn.png`))frames.push(await shot(page,`${label}-turn.png`,state));
  if(state.playerS>=360&&!frames.some(f=>f.file===`${label}-gallery.png`))frames.push(await shot(page,`${label}-gallery.png`,state));
  if(state.playerS>=790&&!frames.some(f=>f.file===`${label}-bridge.png`))frames.push(await shot(page,`${label}-bridge.png`,state));
 }
 await gestures.end();const final=await debug(page);assert(final.finishResult,`${label} did not finish`);
 frames.push(await shot(page,`${label}-finish.png`,final));
 const player=final.racers.find(car=>car.id==='rose');
 const playerActivations=final.events.filter(event=>event.racer==='rose'&&['turbo','shield','magnet','fallback'].includes(event.type));
 if(strategy==='avoid'){
  assert(player.pickups===0,`Avoidance run collected ${player.pickups}`);
  assert(playerActivations.length===0,'Avoidance run activated a prize');
  assert(avoidances.some(row=>row.side==='left')&&avoidances.some(row=>row.side==='right'),'Need bypasses on both sides');
 }else{
  assert(player.pickups>0,'Fight run collected no gifts');
  assert(final.events.some(event=>event.racer==='rose'&&event.type==='contact'),'Fight run had no player contact');
  assert(final.audioEvents.length>0,'Enabled audio produced no effects');
 }
 const contacts={player:final.events.find(event=>event.racer==='rose'&&event.type==='contact'),bot:final.events.find(event=>event.racer!=='rose'&&event.type==='contact')};
 await save(`${label}.json`,{seed:final.seed,finish:final.finishResult,pickups:player.pickups,activations:playerActivations,avoidances,contacts,magnets,audioEvents:final.audioEvents,frames,performance:final.performance,allEvents:final.events});
 console.log(`ACCEPTANCE ${label}`,{time:final.finishResult.time,pickups:player.pickups,avoidances:avoidances.length,magnets:magnets.length,audio:final.audioEvents.length});
 await page.close();
}
async function gridTour(){
 const viewport={width:360,height:720};const page=await pageAt(viewport,'verify=grid&seed=812');await start(page);
 const frames=[await shot(page,'grid-start-360x720.png',await debug(page))];
 for(const [s,x,name] of [[270,-4.2,'grid-turn-left.png'],[360,4.2,'grid-turn-right-gallery.png'],[790,0,'grid-bridge.png'],[897,0,'grid-seam-before.png'],[902,0,'grid-seam-after.png']]){
  for(let n=0;n<5000;n++){
   const state=await debug(page);if(state.playerS>=s)break;
   const remaining=s-state.playerS,chunk=remaining>20?30:3;
   await advance(page,Math.min(chunk,Math.max(1,Math.ceil(remaining*2))),x,false);
  }
  frames.push(await shot(page,name,await debug(page)));
 }
 await page.getByRole('button',{name:'Пауза'}).click();await page.getByRole('button',{name:'Повторить раскладку'}).click();
 await advance(page,132);const cdp=await page.context().newCDPSession(page);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:80,y:520,id:0},{x:250,y:520,id:1}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:140,y:520,id:0},{x:280,y:520,id:1}]});
 await advance(page,60);const multi=await debug(page);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
 const cancelled=await debug(page);await advance(page,60);const afterCancel=await debug(page);
 assert(afterCancel.playerTargetX===cancelled.playerTargetX,'Pointer cancel left inherited input');
 await save('grid-and-input.json',{frames,multitouch:{target:multi.playerTargetX,x:multi.playerX},cancel:{before:cancelled.playerTargetX,after:afterCancel.playerTargetX},viewport});
 await page.close();console.log('ACCEPTANCE grid and input');
}
try{
 if(mode==='clean'||mode==='all')await cleanRun();
 if(mode==='runs'||mode==='all'){await fullRun('avoid',{width:360,height:800},1000);await fullRun('fight',{width:390,height:844},1000);}
 if(mode==='grid'||mode==='all')await gridTour();
 assert(errors.length===0,errors.join('; '));
 await save('browser-errors.json',{errors});
 console.log('ACCEPTANCE OK',mode);
}catch(error){await save('failure.json',{mode,error:String(error),errors});console.error(error);process.exitCode=1;}
finally{await browser.close();server.close();}
