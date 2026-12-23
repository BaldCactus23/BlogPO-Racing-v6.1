import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const dist=join(root,'dist'), shots=join(root,'verification-shots');
await mkdir(shots,{recursive:true});
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.png':'image/png'};
const server=createServer(async(req,res)=>{try{const raw=req.url==='/'?'/index.html':req.url.split('?')[0];const file=resolve(dist,'.'+decodeURIComponent(raw));if(file!==dist&&!file.startsWith(dist+sep)){res.writeHead(403).end();return;}res.writeHead(200,{'content-type':mime[extname(file)]||'application/octet-stream'});res.end(await readFile(file));}catch(error){res.writeHead(404).end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,hasTouch:true,isMobile:true});
const messages=[];
page.on('console',message=>messages.push({type:message.type(),text:message.text()}));
page.on('pageerror',error=>messages.push({type:'pageerror',text:String(error),stack:error.stack}));
page.on('response',response=>{if(response.status()>=400)messages.push({type:'http',text:`${response.status()} ${response.url()}`});});
try{
 await page.goto(`http://127.0.0.1:${server.address().port}/`,{waitUntil:'networkidle'});
 await page.waitForTimeout(4000);
 const data=await page.evaluate(()=>({ready:window.__GAME_READY__,debug:window.__raceDebug?.(),body:document.body.innerText,canvas:[document.querySelector('canvas')?.width,document.querySelector('canvas')?.height]}));
 await page.screenshot({path:join(shots,'diagnostic-title.png')});
 await writeFile(join(root,'browser-diagnostic.json'),JSON.stringify({data,messages},null,2));
 console.log(JSON.stringify({data,messages},null,2));
}finally{await browser.close();server.close();}
