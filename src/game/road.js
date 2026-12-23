import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {road, HALF_ROAD as W, LAP} from './circuit.ts'

// Continuous RIBBONS. U runs across the road, V follows its physical length.
// Adjacent strips share identical edge samples, including the last station.
export function ribbon(l,r,yl,yr,repeat=6,n=450){
  const pos=[],uv=[],idx=[]
  for(let i=0;i<=n;i++){
    const s=i*LAP/n,a=road(s,l),b=road(s,r)
    pos.push(a.x,yl,a.z,b.x,yr,b.z)
    uv.push(0,s/repeat,(r-l)/repeat,s/repeat)
    const j=i*2
    if(i<n)idx.push(j,j+1,j+2,j+2,j+1,j+3)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(idx)
  g.computeVertexNormals()
  const norm=g.getAttribute('normal')
  for(let j=0;j<2;j++){
    const v=new T.Vector3().fromBufferAttribute(norm,j).add(new T.Vector3().fromBufferAttribute(norm,n*2+j)).normalize()
    norm.setXYZ(j,v.x,v.y,v.z)
    norm.setXYZ(n*2+j,v.x,v.y,v.z)
  }
  return g
}
export function texture(c,aniso=4){
  const tex=new T.CanvasTexture(c)
  tex.colorSpace=T.SRGBColorSpace
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.anisotropy=aniso
  tex.generateMipmaps=true
  tex.minFilter=T.LinearMipmapLinearFilter
  return tex
}
export function street(scene,rnd,aniso){
  const draw=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c.getContext('2d')}
  const material=(color,map=null)=>new T.MeshStandardMaterial({color,map,roughness:.94,side:T.DoubleSide})
  function band(a,b,y1,y2,m,t=6,n=450){
    const g=ribbon(a,b,y1,y2,t,n), o=new T.Mesh(g,m)
    o.receiveShadow=true;scene.add(o)
  }
  const c=draw(1024,1024), im=c.createImageData(1024,1024)
  for(let i=0;i<im.data.length;i+=4){
    const x=((i/4)%1024)/1024
    const value=(rnd()+rnd()-1)*24+2.4*Math.cos(x*Math.PI*32)+1.5*Math.cos(x*Math.PI*78)
    im.data[i]=84+value;im.data[i+1]=89+value;im.data[i+2]=105+value
    im.data[i+3]=255
  }
  c.putImageData(im,0,0)
  // Edge occlusion on both verges.
  const gradient=c.createLinearGradient(0,0,1024,0)
  ;[[0,.47],[.048,.09],[.13,0],[.87,0],[.952,.09],[1,.47]].forEach(([f,a])=>gradient.addColorStop(f,'rgba(44,32,49,'+a+')'))
  c.fillStyle=gradient;c.fillRect(0,0,1024,1024)
  const grid=new URLSearchParams(window.location.search).get('verify')==='grid'
  if(grid){
    // The texture spans 12 × 10 m; the road uses 10.8 m of its width.
    for(let y=0;y<10;y++)for(let x=0;x<12;x++){
      c.fillStyle=(x+y)%2?'#d9e5eb':'#5c6f7b';c.fillRect(x*c.canvas.width/12,y*c.canvas.height/10,c.canvas.width/12,c.canvas.height/10)
    }
    c.strokeStyle='#ffdd55';c.lineWidth=3
    for(let x=0;x<=12;x++){c.beginPath();c.moveTo(x*c.canvas.width/12,0);c.lineTo(x*c.canvas.width/12,c.canvas.height);c.stroke()}
    for(let y=0;y<=10;y++){c.beginPath();c.moveTo(0,y*c.canvas.height/10);c.lineTo(c.canvas.width,y*c.canvas.height/10);c.stroke()}
  }
  const asphalt=material(0xffffff,texture(c.canvas,aniso))
  const mesh=new T.Mesh(ribbon(-W,W,0,0,10),asphalt)
  const uv=mesh.geometry.getAttribute('uv')
  for(let i=0;i<uv.count;i++)uv.setX(i,grid?(i%2)*.9:i%2)
  mesh.receiveShadow=true;scene.add(mesh)
  const stone=material(0xffe4be),milk=material(0xfff6db),side=material(0xdab28b)
  const curb=draw(128,256)
  curb.fillStyle='#fff6db';curb.fillRect(0,0,128,256)
  curb.fillStyle='#e95b48';curb.fillRect(0,0,128,128)
  const blocks=material(0xffffff,texture(curb.canvas,aniso))
  const dash=draw(64,256);dash.fillStyle='#fff9dd';dash.fillRect(0,0,64,124)
  const lines=material(0xffffff,texture(dash.canvas,aniso));lines.alphaTest=.46
  for(const d of [-1,1]){
    band(d*1.8-.063,d*1.8+.063,.012,.012,lines,9)
    band(d*5.16-.065,d*5.16+.065,.012,.012,milk)
    band(d*W,d*5.52,0,.115,blocks,3)
    band(d*5.52,d*5.86,.115,.115,blocks,3)
    band(d*5.86,d*(d>0?6.9:18),.115,.115,stone)
    band(d*6.9,d*6.9,.11,-3.5,side)
  }
  band(6.23,6.23,.115,.39,side);band(6.23,6.69,.39,.39,milk)
  band(6.23,6.23,1,1.16,stone);band(6.23,6.7,1.16,1.16,milk)
  const finish=draw(256,256);finish.fillStyle='#fff3db';finish.fillRect(0,0,256,256)
  finish.fillStyle='#302f42';finish.fillRect(0,0,128,128);finish.fillRect(128,128,128,128)
  const strip=new T.Mesh(new T.PlaneGeometry(10.8,1.08),material(0xffffff,texture(finish.canvas,aniso)))
  strip.material.map.repeat.set(10,1)
  strip.rotation.x=-Math.PI/2;strip.position.y=.022;strip.receiveShadow=true;scene.add(strip)
  // Static ribbons share world-space UVs; batch equal materials into one draw each.
  const materials=new Set([asphalt,stone,milk,side,blocks,lines,strip.material])
  const batches=new Map()
  scene.updateMatrixWorld(true)
  for(const object of [...scene.children]){
    if(!object.isMesh||!materials.has(object.material))continue
    if(!batches.has(object.material))batches.set(object.material,[])
    batches.get(object.material).push(object)
  }
  for(const [mat,objects] of batches){
    const geometries=objects.map(object=>object.geometry.clone().applyMatrix4(object.matrixWorld))
    const merged=new T.Mesh(mergeGeometries(geometries,false),mat)
    merged.receiveShadow=true
    for(const object of objects){scene.remove(object);object.geometry.dispose()}
    for(const geometry of geometries)geometry.dispose()
    scene.add(merged)
  }
}
