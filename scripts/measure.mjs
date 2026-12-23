import {drive,spawn,STEP} from '../src/game/drive.ts'
import {FINISH} from '../src/game/circuit.ts'
let c=spawn(), lap=null, n=0, log=[]
while(c.s<FINISH && n<6000){
  if(n%30===0)log.push({time:n*STEP,s:+c.s.toFixed(2),kmh:+(3.6*c.speed).toFixed(2)})
  let b=drive(c,{target:0})
  if(c.s<900&&b.s>=900)lap=+(STEP*(n+(900-c.s)/b.ds)).toFixed(3)
  if(b.s>=FINISH)console.log(JSON.stringify({test:"free run, no gifts or traffic; actual game modules",lap,finish:+(STEP*(n+(FINISH-c.s)/b.ds)).toFixed(3),log},null,1))
  c=b;n++
}
