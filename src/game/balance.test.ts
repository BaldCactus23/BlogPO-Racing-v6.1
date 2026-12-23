import { describe, it } from 'vitest';
import { mkdir, writeFile } from 'node:fs/promises';
import { RaceSimulation } from './simulation';
import { road } from './circuit';
import type { RaceState } from './types';

const STEP=1/60;
type Strategy='idle'|'left'|'skilled';
function targetFor(state:RaceState,strategy:Strategy):number{
 if(strategy==='idle')return 0;
 if(strategy==='left')return -4.2;
 const player=state.racers.find(car=>car.id==='rose')!;
 const vehicles=[...state.racers,...state.traffic];
 const ahead=vehicles.filter(car=>car!==player&&car.s>player.s&&car.s-player.s<24&&Math.abs(car.x-player.x)<1.9).sort((a,b)=>a.s-b.s)[0];
 if(ahead){
  const candidates=[-3.7,-2.1,0,2.1,3.7];
  return candidates.map(x=>({x,cost:Math.abs(x-player.x)*.16+vehicles.filter(car=>car!==player&&car.s>player.s-3&&car.s<player.s+20&&Math.abs(car.x-x)<1.5).length*8+(Math.abs(x-ahead.x)<1.7?10:0)})).sort((a,b)=>a.cost-b.cost)[0].x;
 }
 const gift=state.gifts.filter(item=>!item.claimedBy&&item.s>player.s+3&&item.s<player.s+75).sort((a,b)=>a.s-b.s)[0];
 if(gift)return gift.x;
 const curve=road(player.s+25).curvature;
 return curve>.002?-1.8:curve<-.002?1.8:0;
}
function run(seed:number,strategy:Strategy){
 const sim=new RaceSimulation(seed,{countdown:false});sim.start();
 for(let frame=0;frame<8000&&sim.state.phase!=='finished';frame++)sim.step(STEP,targetFor(sim.state,strategy));
 if(!sim.state.finishResult)throw new Error(`No finish ${seed}/${strategy}: ${JSON.stringify({player:sim.player,traffic:sim.state.traffic.map(car=>({id:car.id,s:car.s,x:car.x,speed:car.speed})),lastEvents:sim.state.events.slice(-8)})}`);
 const playerEvents=sim.state.events.filter(event=>event.racer==='rose');
 return {seed,strategy,time:sim.state.finishResult.time,place:sim.state.finishResult.place,
  pickups:sim.player.pickups,contacts:playerEvents.filter(event=>event.type==='contact').length,
  magnets:sim.state.events.filter(event=>event.type==='magnet'&&event.outcome.startsWith('warning')).length,
  fallbacks:sim.state.events.filter(event=>event.type==='fallback').length,
  overtakes:Math.max(0,3-sim.state.finishResult.place)};
}
const median=(values:number[])=>{const sorted=[...values].sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)];};

describe('20-layout race balance evidence',()=>{
 it('writes comparable idle, edge and active-driving results',async()=>{
  const seeds=Array.from({length:20},(_,index)=>(1000+index*7919)>>>0);
  const runs=seeds.flatMap(seed=>(['idle','left','skilled'] as Strategy[]).map(strategy=>run(seed,strategy)));
  const strategies=(['idle','left','skilled'] as Strategy[]).map(strategy=>{
   const selected=runs.filter(run=>run.strategy===strategy);
   return {strategy,medianTime:median(selected.map(run=>run.time)),medianContacts:median(selected.map(run=>run.contacts)),
    winRate:selected.filter(run=>run.place===1).length/selected.length,meanPickups:selected.reduce((sum,run)=>sum+run.pickups,0)/selected.length,
    magnets:selected.reduce((sum,run)=>sum+run.magnets,0),fallbacks:selected.reduce((sum,run)=>sum+run.fallbacks,0)};
  });
  await mkdir(new URL('../../verification/',import.meta.url),{recursive:true});
  await writeFile(new URL('../../verification/balance.json',import.meta.url),JSON.stringify({seeds,runs,strategies},null,2));
  console.log('BALANCE',JSON.stringify(strategies));
 },30000);
});
