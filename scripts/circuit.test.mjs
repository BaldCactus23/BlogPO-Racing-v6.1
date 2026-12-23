import {test} from 'node:test'
import assert from 'node:assert/strict'
import {road, wrap, signedGap, lapAt, crossings, claim, touch, steer, seamError, STATIONS, LAP, FINISH, HALF_ROAD} from '../src/game/circuit.ts'

const b={id:'1.1',s:125,x:-2.6,width:1.1,length:1.1}
const car={id:'rose',s0:117,s1:135,x0:-2.6,x1:-2.6,width:1.9,length:4}
test('two laps and continuous geometry, starting grid does not finish',()=>{
  assert.equal(FINISH,1800)
  assert.ok(seamError<1e-8)
  assert.deepEqual(crossings(-5,3),[])
  assert.deepEqual(crossings(899,901),[{s:900,fraction:.5,finish:false}])
  assert.equal(crossings(900,901).length,0)
  assert.deepEqual(crossings(1799,1803),[{s:1800,fraction:.25,finish:true}])
  assert.deepEqual([-3,0,899,900,1799,1800].map(lapAt),[1,1,1,2,2,2])
  assert.equal(wrap(-1),899)
  assert.equal(signedGap(899,2),3)
  assert.equal(signedGap(902,899),-3)
  for(const offset of [-HALF_ROAD,0,HALF_ROAD]){
    const a=road(899.99,offset),z=road(900.01,offset)
    assert.ok(Math.hypot(a.x-z.x,a.z-z.z)<.021)
    assert.ok(Math.hypot(a.tx-z.tx,a.tz-z.tz)<.001)
  }
})
test('road length 900m and no overlapping non-neighbouring sections',()=>{
  let path=0
  const samples=Array.from({length:LAP},(_,i)=>road(i))
  for (const [i,p] of samples.entries()) {
    const q=samples[(i+1)%LAP]
    path+=Math.hypot(p.x-q.x,p.z-q.z)
    assert.ok(Math.abs(p.curvature)*HALF_ROAD<.15)
    for(let j=i+1;j<LAP;j++){
      if (Math.abs(signedGap(i,j))<20) continue
      assert.ok(Math.hypot(p.x-samples[j].x,p.z-samples[j].z)>2*HALF_ROAD+2)
    }
  }
  assert.ok(Math.abs(path-LAP)<.05)
})
test('one station at most in a 120m lookahead',()=>{
  assert.equal(STATIONS.length,5)
  const stations=[...STATIONS,...STATIONS.map(s=>s+LAP)]
  for(let i=1;i<stations.length;i++) assert.ok(stations[i]-stations[i-1]>120)
})
test('bypass on either side, no award for crossing a metre marker',()=>{
  for (const x of [-4.25,0,4.25]) assert.equal(touch({...car,x0:x,x1:x},b),null)
  const used=new Set()
  assert.equal(claim(b,[{...car,x0:0,x1:0}],used),null)
  assert.equal(used.size,0)
})
test('two-dimensional crossing including skipped frame and late lane change',()=>{
  const f=touch(car,b)
  assert.ok(f>0 && f<1)
  assert.equal(touch({...car,x0:4,x1:-2.6},b),null)
  assert.equal(touch({...car,s0:130,s1:132},b),null)
})
test('first physical touch wins, not array order or player priority',()=>{
  const bot={...car,id:'mint',s0:120}
  for(const group of [[car,bot],[bot,car]]){
    const used=new Set()
    assert.equal(claim(b,group,used).id,'mint')
    assert.equal(claim(b,[car],used),null)
    assert.equal(claim({...b,id:'2.1',s:1025},[{...car,s0:1017,s1:1035}],used).id,'rose')
  }
})
test('steering speed and acceleration capped, settles without snap',()=>{
  let d={x:0,vx:0}
  for(let i=0;i<80;i++){
    const q=steer(d,2.35,1/60)
    assert.ok(Math.abs(q.vx-d.vx)<=31/60+1e-8)
    assert.ok(Math.abs(q.vx)<=6.8)
    if(i===0)assert.ok(q.x<.01)
    if(i===38)assert.ok(q.x>2.1)
    d=q
  }
  assert.ok(Math.abs(d.x-2.35)<.002)
})
