import * as T from 'three'
import {road,LAP} from './circuit.ts'
import {street} from './road.js'
const up=new T.Vector3(0,1,0)
export function locate(s,offset=0,y=0){
  const p=road(s,offset)
  return {p:new T.Vector3(p.x,y,p.z),a:Math.atan2(-p.tx,-p.tz)}
}
export function makeCoast(world,renderer){
 let seed=1438
 const rnd=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
 const sky=new T.Mesh(new T.SphereGeometry(480,40,24),new T.ShaderMaterial({
  side:T.BackSide,depthWrite:false,vertexShader:'varying vec3 d; void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec3 d;
   float rnd2(vec2 p){return fract(sin(dot(p,vec2(51.31,17.15)))*4573.12);}
   float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
     return mix(mix(rnd2(i),rnd2(i+vec2(1.,0.)),f.x),mix(rnd2(i+vec2(0.,1.)),rnd2(i+vec2(1.,1.)),f.x),f.y);}
   void main(){vec3 v=normalize(d);float h=clamp(v.y*1.8,0.,1.);
   vec3 base=mix(vec3(1.,.885,.78),vec3(.028,.35,.96),pow(h,.46));
   vec2 cloud=1.65*v.xz/max(v.y,.07);
   float f=noise2(cloud)*.56+noise2(cloud*2.4)*.26+noise2(cloud*5.3)*.13+noise2(cloud*10.6)*.05;
   base=mix(base,vec3(1.,.98,.96),.82*smoothstep(.53,.74,f)*smoothstep(.08,.21,v.y));
   float k=max(dot(v,normalize(vec3(-.32,.52,-.92))),0.);
   gl_FragColor=vec4(base+vec3(1.,.87,.67)*(.49*pow(k,27.)+2.*pow(k,490.)),1.);
   #include <colorspace_fragment>
   }`}))
 sky.renderOrder=-1;world.add(sky)
 world.fog=new T.FogExp2(0xc7e4fa,.00385)
 const hemi=new T.HemisphereLight(0xfff7f0,0x96b4dd,1.32);world.add(hemi)
 const sun=new T.DirectionalLight(0xffe6cb,2.06)
 sun.castShadow=false;sun.shadow.mapSize.set(1536,1536)
 Object.assign(sun.shadow.camera,{left:-30,right:30,top:30,bottom:-30,near:.5,far:128})
 sun.shadow.normalBias=.025;sun.shadow.bias=-.00022;world.add(sun,sun.target)
 const aniso=Math.min(8,renderer.capabilities.getMaxAnisotropy())
 street(world,rnd,aniso)
 const sea=new T.Mesh(new T.PlaneGeometry(1200,1200),new T.ShaderMaterial({
  vertexShader:`varying vec3 wp;void main(){wp=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);}`,
  uniforms:{time:{value:0}},
  fragmentShader:`varying vec3 wp;uniform float time;
   void main(){vec2 p=wp.xz;float d=length(wp-cameraPosition);
   vec2 uv=p*vec2(.95,3.2);float t=time*.73;
   float w=sin(uv.y*2.1+sin(uv.x*1.6+t)*1.4-t)+.55*sin(uv.x*2.+uv.y*3.2+cos(t+uv.x))+.36*sin(uv.x+uv.y*5.1+t);
   vec3 c=mix(vec3(.008,.61,.68),vec3(.012,.32,.67),smoothstep(5.,65.,d));
   c+=.04*w+.58*smoothstep(1.5,1.89,w)*(1.-smoothstep(17.,64.,d));
   gl_FragColor=vec4(mix(c,vec3(.47,.74,.94),smoothstep(45.,240.,d)),1.);
   #include <colorspace_fragment>
  }`}))
 sea.position.y=-2.55;sea.rotation.x=-Math.PI/2;world.add(sea)
 const box=new T.BoxGeometry(),ball=new T.IcosahedronGeometry(.5,0),leaf=new T.IcosahedronGeometry(.5,0)
 const post=new T.CylinderGeometry(.5,.5,1,8),taper=new T.CylinderGeometry(.21,.5,1,10)
 const groups=new Map(), tmp=new T.Object3D()
 const add=(g,pos,size,color,angle=0,rx=0,rz=0,shadow=true,station=null)=>{
   tmp.position.copy(pos);tmp.rotation.set(rx,angle,rz,'YXZ');tmp.scale.set(...size);tmp.updateMatrix()
   const k=g.uuid+shadow
   if(!groups.has(k))groups.set(k,{g,shadow,items:[]})
   groups.get(k).items.push([tmp.matrix.clone(),new T.Color(color),station])
 }
 function frame(s,x){
   const {p,a}=locate(s,x)
   return (g,x,y,z,w,h,b,col,rx=0,rz=0,shadow=true)=>add(g,new T.Vector3(x,y,z).applyAxisAngle(up,a).add(p),[w,h,b],col,a,rx,rz,shadow,s)
 }
 const colors=[0xffd888,0xf1af85,0xffe0ad,0xffb9a1,0xffedc5,0xe6a879]
 // Sparkling bay, a ridge of small warm houses and sailboats beyond the rail.
 for(let i=0;i<55;i++){
   const t=i/55*2*Math.PI, x=-97+Math.cos(t)*264,z=20+Math.sin(t)*330
   const h=18+rnd()*45
   add(ball,new T.Vector3(x,-12,z),[125,h*2,112],i%3?0x396d7e:0x567e66,t,0,0,false)
   const cx=x-Math.cos(t)*51,cz=z-Math.sin(t)*51
   add(ball,new T.Vector3(cx,-6,cz),[64,19,63],0x58896a,t,0,0,false)
   if(i%5>1)for(let j=0;j<18;j++){
     const px=cx+rnd()*32-16,pz=cz+rnd()*32-16,ht=3.6+rnd()*7
     add(box,new T.Vector3(px,ht*.5-1.35,pz),[4,ht+3.2,4],colors[j%6],t,0,0,false)
     add(box,new T.Vector3(px,ht+.5,pz),[4.25,.85,4.25],0xc56547,t,0,0,false)
   }
 }
 for(let i=0;i<LAP;i+=1.25){
   const f=frame(i,6.46)
   f(box,0,.71,0,.255,.72,.255,0xffe8c1,0,0,false)
   if(i%5===0)f(box,0,.72,0,.52,1.21,.52,0xffedcf)
   if(i%30===0){
     f(box,0,1.32,0,.67,.23,.74,0xad6451)
     for(let k=0;k<13;k++)f(leaf,(rnd()-.5)*.58,1.42+rnd()*.49,(rnd()-.5)*1.1,.41,.4,.38,[0x617d33,0xf5637a,0xec226c,0x358753][k%4],0,0,false)
   }
   if(i%45===0){
     const fs=frame(i,33+rnd()*22)
     fs(ball,0,-2.53,0,2,1.5,6.5,0xfff7e2,0,0,false)
     fs(post,0,1.5,0,.09,8,.09,0x65474a,0,0,false)
     fs(taper,0,.82,-.89,.12,5.7,2.7,0xfff4da,.23,0,false)
     fs(taper,0,.45,.86,.14,4.7,2.2,0xff7047,-.26,0,false)
   }
 }
 for(let s=0;s<900;s+=10){
   const f=frame(s,-11.35)
   const terrace=s>=745&&s<855
   if(!terrace && s%100<70){
     const h=6+Math.floor(rnd()*3)*2.8
     f(box,0,h*.5,0,5,h,9.82,colors[Math.floor(rnd()*6)])
     f(box,0,h+.17,0,5.6,.5,10,0xb55233)
     f(box,2.48,h-.15,0,.53,.34,9.99,0xffedc5)
     f(box,2.45,.5,0,.21,.92,9.9,0xde9c6e)
     for(let z of [-3.25,0,3.25]){
       f(box,2.56,1.35,z,.16,2.5,2.34,0xffebc9)
       f(box,2.66,1.33,z,.09,2.4,2.1,0x21586a)
       f(box,2.75,1.35,z,.08,2.49,.08,0xdac5a3)
       for(let y=4.32;y<h-.6;y+=2.8){
         f(box,2.53,y,z,.12,1.95,1.35,0xfceecc)
         f(box,2.62,y,z,.1,1.7,1.2,0x387383)
         f(box,2.76,y-.94,z,.64,.15,1.9,0xfff6d7)
         for(const side of [-1,1])f(box,2.64,y,z+.96*side,.13,1.76,.5,0x25716b)
         if(y<5){
           f(box,2.95,y-.69,z,.3,.34,1.64,0x9c503b)
           for(let i=0;i<7;i++)f(leaf,2.96+rnd()*.14,y-.48+rnd()*.22,z+i*.23-.72,.5,.51,.51,i%3?0xda2172:0x437d26,0,0,false)
         }
       }
     }
     for(let i=0;i<19;i++){
       const z=(i-9)*.48,col=i%2?0xfff1d3:(s%30===0?0x139d91:0xf45056)
       f(box,3.43,2.84,z,2,.1,.48,col,0,-.28)
       f(box,4.36,2.45,z,.1,.32,.48,col)
     }
   }
   if(!terrace&&s%100>=60){
     f(post,1.4,2.2,0,.42,4.4,.42,0x7c5238)
     for(let t=0;t<15;t++){
       const a=t*2.41
       f(ball,1.5+Math.cos(a)*rnd()*2,4.9+rnd()*2,Math.sin(a)*2.1,2.65,2.55,2.93,[0x316a32,0x638d35,0x5f9f34,0x387333][t%4])
     }
     for(let i=0;i<24;i++)f(leaf,3.53+rnd()*.53,4.18+rnd()*2.31,(rnd()-.5)*4.7,.25,.28,.24,0xffbb1c,0,0,false)
   }
   if(!terrace&&s%20===0){
     f(post,4.8,2.14,3,.11,4.18,.11,0x354256)
     f(post,4.8,.52,3,.28,1,.28,0x354256)
     f(box,4.8,4.23,3,.4,.59,.4,0xffd98a)
     f(taper,4.8,4.62,3,.74,.29,.74,0x39475b)
   }
 }
 // True masonry portals normal to the centreline. The span clears both kerbs.
 for(const s of [48,60,72,84,335,347,359,371,383,395,407]){
   const f=frame(s,0),r=6.55
   for(let x of [-r,r]){
     f(box,x,1.56,0,.96,3.12,1.08,0xe8c493)
     for(let h of [.35,2.82])f(box,x,h,0,1.27,.46,1.46,0xffe2b4)
   }
   for(let j=0;j<27;j++){
     const a=(j+.5)*Math.PI/27
     f(box,r*Math.cos(a),3.06+r*Math.sin(a),0,.93,.855,1.07,j%3===0?0xf1c494:0xffdfaf,0,a)
   }
 }
 // Bridge entrance pillars sit outside the vehicle envelope.
 for(let s=750;s<=850;s+=10){
   for(const x of [-6.45,6.45]){
     const f=frame(s,x)
     f(box,0,1.06,0,.63,2.12,.63,0xffddab)
     f(ball,0,2.32,0,.69,.69,.69,0xffe8c1)
     if(x<0)f(box,0,.65,-5,.3,.88,10.55,0xffe5b9)
   }
 }
 const beacon=frame(792,-25)
 beacon(taper,0,6,0,6,16,6,0xffecd4);beacon(post,0,14,0,3,.72,3,0xe2523e)
 beacon(post,0,15,0,2.1,1.4,2.1,0xffd568);beacon(taper,0,16.4,0,3.35,1.65,3.35,0xba3a31)
 const matte=new T.MeshStandardMaterial({roughness:.92})
 const batches=[]
 for (const {g,items,shadow} of groups.values()){
   const m=new T.InstancedMesh(g,matte,items.length)
   batches.push({m,items})
   m.frustumCulled=false
   m.castShadow=shadow;m.receiveShadow=true
   world.add(m)
 }
 let station=-100
 return (camera,s,time)=>{
  const current=Math.floor(s/12)*12
  if(station!==current){
   station=current
   for(const {m,items} of batches){
     let n=0
     for(const [mat,color,at] of items){
       const delta=(at-station+LAP*3+14)%LAP-14
       if(at!==null && delta>150)continue
       m.setMatrixAt(n,mat);m.setColorAt(n,color);n++
     }
     m.count=n;m.instanceMatrix.needsUpdate=true
     if(m.instanceColor)m.instanceColor.needsUpdate=true
   }
  }
  sky.position.copy(camera.position)
  sea.material.uniforms.time.value=time
  const p=locate(s+9).p
  sun.target.position.copy(p);sun.position.copy(p).add(new T.Vector3(-25,44,-29))
 }
}
