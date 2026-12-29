import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';

const snapshots=process.argv.slice(2);
if(snapshots.length!==3)throw new Error('Usage: node tests/performance.mjs <main> <prior-draft> <revised-draft>');
const names=['main','draft','revised'];
const roots=Object.fromEntries(names.map((name,i)=>[name,path.resolve(snapshots[i])]));
for(const root of Object.values(roots))fs.accessSync(path.join(root,'index.html'),fs.constants.R_OK);
const repetitions=Number(process.env.BENCH_RUNS||7);
if(!Number.isSafeInteger(repetitions)||repetitions<1)throw new Error('BENCH_RUNS must be a positive integer');
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8'};
let requests=[];
const data=new Map();
const server=http.createServer((req,res)=>{
 try{
   const [,variant,...parts]=new URL(req.url,'http://127.0.0.1').pathname.split('/');
   const root=roots[variant],resource=path.resolve(root,...parts);
   if(!resource.startsWith(root+path.sep)&&resource!==root)throw Error('invalid route');
   const file=fs.statSync(resource).isDirectory()?path.join(resource,'index.html'):resource;
   if(!data.has(file)){const body=fs.readFileSync(file);data.set(file,{bytes:body.length,compressed:gzipSync(body)});}
   const entry=data.get(file);
   requests.push({file:path.relative(root,file),bytes:entry.bytes,gzip:entry.compressed.length});
   setTimeout(()=>{res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Content-Encoding':'gzip','Cache-Control':'public, max-age=60'});res.end(entry.compressed)},75+Math.ceil(entry.compressed.length/160));
 }catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
const samples={};
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 for(let rep=0;rep<repetitions;rep++){
  for(const variant of rep%2===0?['main','draft','revised']:['revised','draft','main']){
   for(const mode of ['shelf','book']){
    const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>r.abort());
    await context.route('https://fonts.googleapis.com/**',async route=>{await new Promise(r=>setTimeout(r,280));await route.fulfill({contentType:'text/css',body:''}).catch(()=>{})});
    const page=await context.newPage();
    await page.addInitScript(mode=>{
      const selector=mode==='shelf'?'.bookcard[data-key="mesmin"]':'#book-mesmin:not([hidden])';
      function ready(){
        if(document.readyState!=='loading'&&document.querySelector(selector)&&!window.readerReady){
          window.readerReady=performance.now();
        }
      }
      document.addEventListener('DOMContentLoaded',ready);
      const obs=new MutationObserver(ready);obs.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
    },mode);
    requests=[];
    await page.goto(origin+'/'+variant+'/'+(mode==='book'?'?b=mesmin':''),{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.readerReady);
    const result=await page.evaluate(()=>({ready:window.readerReady,firstPaint:performance.getEntriesByName('first-contentful-paint')[0]?.startTime??null,catalogStart:performance.getEntriesByType('resource').find(e=>e.name.endsWith('/catalog.json'))?.startTime??null}));
    const key=variant+' '+mode;
    (samples[key]??=[]).push({...result,requests:requests.length,fragments:requests.filter(r=>r.file.startsWith('books/')).length,total:requests.reduce((n,r)=>n+r.bytes,0),gzip:requests.reduce((n,r)=>n+r.gzip,0),index:requests.find(r=>r.file==='index.html')?.bytes});
    await context.close();
   }
  }
 }
 const keys=Object.keys(samples);
 for(const key of keys){
  const set=samples[key];
  const median=field=>{const a=set.map(r=>r[field]).filter(x=>x!==null).sort((x,y)=>x-y);return a.length?Math.round(a[a.length>>1]):null};
  console.log(JSON.stringify({key,...Object.fromEntries(['ready','firstPaint','catalogStart','requests','fragments','total','gzip','index'].map(k=>[k,median(k)])),samples:set.map(r=>Math.round(r.ready))}));
 }
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
