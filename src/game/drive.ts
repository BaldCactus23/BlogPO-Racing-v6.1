import {road, steer} from './circuit.ts'
export type Car = {s:number, x:number, vx:number, speed:number}
export type Controls = {target:number, turbo?:boolean, slip?:boolean, brake?:boolean, limit?:number}
export const STEP=1/60
export const CRUISE=34
const clamp=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v))
export function spawn(s=0,x=0):Car {return {s,x,vx:0,speed:0}}

// Front bumper s in metres, speed in m/s. Run one fixed 1/60 s step.
// Car-car contact is resolved after prediction and before prize intersections.
export function drive(c:Car,u:Controls){
  const next=steer(c,u.target,STEP)
  const factor=u.turbo?1.15:(u.slip?1.12:1)
  const k=road(c.s).curvature
  const limit=CRUISE*factor
  let goal=limit
  // Sample the approaching bend. Decelerate before the apex, not after it.
  for(let d=0;d<=72;d+=4){
    const curve=d===0?k:road(c.s+d).curvature
    const radius=(1+c.x*curve)/Math.max(1e-6,Math.abs(curve))
    goal=Math.min(goal, Math.sqrt(9.0*radius+2*6.5*d))
  }
  goal=Math.min(goal,u.limit??Infinity)
  if(u.brake)goal=0
  const available=(7.8-3.35*clamp(c.speed/CRUISE,0,1))+(factor>1?2.45:0)
  const drag=Math.min(2.8,Math.abs(next.vx-c.vx)/STEP*.068+Math.abs(c.vx)*.09)
  const a=clamp((goal-c.speed)*3.2-drag,u.brake?-11:-8.5,available)
  const speed=Math.max(0,c.speed+STEP*a)
  // No sideways movement at a standstill. Steer progressively as speed builds.
  const vx=clamp(next.vx,-speed*.38,speed*.38)
  const x=clamp(c.x+vx*STEP,-4.33,4.33)
  const meanV=(speed+c.speed)*.5
  const ds=STEP*Math.sqrt(Math.max(0,meanV*meanV-vx*vx))/(1+x*k)
  const wheelTurn=Math.atan(2.48*k)-Math.atan2(vx,Math.max(speed,6))*.5
  return {s:c.s+ds,x,vx,speed,goal,accel:a,ds,wheelTurn,
    yawOffset:-Math.atan2(vx,Math.max(6,speed)),
    roll:clamp(-k*speed*speed*.003+(vx-c.vx)/STEP*.001,-.055,.055),
    pitch:clamp(a*.003,-.045,.03),
    brakeLights:a < -1.25}
}
