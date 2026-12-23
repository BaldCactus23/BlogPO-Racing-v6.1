import {test} from 'node:test'
import assert from 'node:assert/strict'
import {drive,spawn,STEP,CRUISE} from '../src/game/drive.ts'
import {FINISH} from '../src/game/circuit.ts'
function run(c,n,controls={target:0}){
  const arr=[c]
  for(let i=0;i<n;i++){c=drive(c,controls);arr.push(c)}
  return arr
}
test('starts at rest, gains speed continuously, no skating at zero speed',()=>{
  const data=run(spawn(),300)
  assert.equal(data[0].speed,0)
  for(let i=1;i<data.length;i++)assert.ok(data[i].speed>data[i-1].speed)
  assert.ok(data[60].speed*3.6>20 && data[60].speed*3.6<32)
  assert.ok(data[300].speed*3.6>95)
  assert.equal(run(spawn(),60,{target:4,brake:true}).at(-1).x,0)
})
test('actual curve braking then recovery, without a pickup',()=>{
  let c={...spawn(155),speed:CRUISE}
  const rows=run(c,660)
  const low=Math.min(...rows.map(p=>p.speed))
  assert.ok(low<25 && low>20)
  assert.ok(rows.some(p=>p.s<255&&p.brakeLights))
  assert.ok(rows.at(-1).speed>32)
})
test('straight-line turbo changes actual travel, even when steering',()=>{
  const c={...spawn(365),speed:34}
  for(const target of [0,2.35]){
    const a=run(c,100,{target}).at(-1),b=run(c,100,{target,turbo:true}).at(-1)
    assert.ok(b.s-a.s>4)
    assert.ok(b.speed>a.speed+3)
  }
})
test('coasting after turbo does not snap down. Brake and gas alter position',()=>{
  const c={...spawn(380),speed:38}
  const first=drive(c,{target:0})
  assert.ok(first.speed>37.8 && first.speed<38)
  const br=run(c,60,{target:0,brake:true}).at(-1)
  assert.ok(br.speed<28 && br.brakeLights)
  assert.ok(run(br,60).at(-1).speed>br.speed)
})
test('both laps without gifts, no jump or reset at seam',()=>{
  let c=spawn(),prev=0,hit=0,n=0
  while(c.s<FINISH && n<6000){
    const q=drive(c,{target:0})
    assert.ok(q.ds>0 && q.ds<.7)
    assert.ok(Math.abs(q.speed-prev)<=8.51*STEP)
    if(c.s<900&&q.s>=900){hit++;assert.ok(q.speed>30)}
    prev=q.speed;c=q;n++
  }
  assert.equal(hit,1)
  assert.ok(c.s>=FINISH && n*STEP>50 && n*STEP<74)
})
