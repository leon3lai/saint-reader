import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {chromium,webkit} from 'playwright-core';

const root=path.resolve(import.meta.dirname,'..');
const engine=process.env.TEST_ENGINE||'chromium';
const chrome=process.env.CHROME_PATH;
const mount='/saint-reader/';
const manifest=fs.readFileSync(path.join(root,'offline-manifest.js'),'utf8');
const prepared=JSON.parse(manifest.slice(manifest.indexOf('{'),manifest.lastIndexOf('}')+1));
const initial=prepared.revision;
const changedBook='books/mesmin.html';
const changedBytes=Buffer.concat([fs.readFileSync(path.join(root,changedBook)),Buffer.from('<!-- next release test fixture -->')]);
const changedHash=createHash('sha256').update(changedBytes).digest('hex');
let revision=initial,holdInstall=true,cutNetwork=false,brokenInstall=false;
let releaseInstall;
const gate=new Promise(resolve=>{releaseInstall=resolve});
const seen=[];
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(!url.pathname.startsWith(mount)){res.writeHead(404).end();return}
  let name=url.pathname.slice(mount.length);
  seen.push(name);
  if(cutNetwork){req.socket.destroy();return}
  if(name===''||name.endsWith('/'))name+='index.html';
  if(name==='offline-manifest.js'&&holdInstall)await gate;
  if(brokenInstall&&name==='assets/reader.css'){res.writeHead(503).end();return}
  const filename=path.resolve(root,name);
  try{
    assert.ok(filename.startsWith(root+path.sep));
    if(fs.statSync(filename).isDirectory()){res.writeHead(301,{Location:url.pathname+'/'+url.search}).end();return}
    const changed=revision.endsWith('-next');
    let content=fs.readFileSync(filename);
    if(name==='offline-manifest.js'){
      content=manifest.replace(initial,revision);
      if(changed)content=content.replace(prepared.fragments[changedBook],changedHash);
    }else if(changed&&name===changedBook)content=changedBytes;
    const type={'.html':'text/html','.js':'application/javascript','.json':'application/json','.css':'text/css'}[path.extname(name)]||'application/octet-stream';
    res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'}).end(content);
  }catch{res.writeHead(404).end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port+mount;
const browser=engine==='webkit'?await webkit.launch():
  await chromium.launch({executablePath:chrome||undefined,args:['--disable-background-networking']});
const mark=name=>console.log('PASS offline '+name);
try{
  const context=await browser.newContext();
  const page=await context.newPage();
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const go=async (page,suffix='')=>page.goto(origin+suffix,{waitUntil:'domcontentloaded'});
  const visible=(page,selector)=>page.waitForSelector(selector+':visible');
  await go(page);
  await visible(page,'.bookcard[data-key=mesmin]');
  assert.equal(seen.some(name=>name.startsWith('books/')),false);
  assert.equal(await page.evaluate(()=>!!navigator.serviceWorker),true,'service worker API available on loopback');
  await page.locator('.bookcard[data-key=mesmin]').click();
  await visible(page,'#book-mesmin');
  assert.equal(await page.evaluate(()=>!!navigator.serviceWorker.controller),false,'first book opens before install completes');
  holdInstall=false;releaseInstall();
  await page.waitForFunction(()=>navigator.serviceWorker.controller&&document.querySelector('#offlineNotice').textContent.includes('已儲存'));
  assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller.scriptURL.endsWith('/saint-reader/sw.js')),true);
  assert.deepEqual(await page.evaluate(async()=>{
    const names=await caches.keys(),cache=await caches.open(names.find(n=>n.endsWith(':books')));
    return (await cache.keys()).map(entry=>new URL(entry.url).pathname);
  }),[mount+'books/mesmin.html']);
  mark('cold shelf reads no books; a book opened before control is saved and acknowledged');

  // A real search fetches other fragments, but does not save them as offline books.
  await go(page);
  await visible(page,'#hq');
  await page.locator('#hq').fill('阿德萊德');
  await visible(page,'#hits .hit');
  assert.ok(seen.includes('search/adelaide.json'));
  assert.ok(!seen.includes('books/adelaide.html'));
  assert.equal(await page.evaluate(async()=>{
    const names=await caches.keys(),cache=await caches.open(names.find(n=>n.endsWith(':books')));
    return (await cache.keys()).some(entry=>entry.url.includes('/adelaide.html'));
  }),false);
  mark('cross-book search does not count as opening a book');

  await page.evaluate(()=>{
    localStorage.setItem('preview-paper','sepia');
    localStorage.setItem('preview-pos-mesmin','mesmin-c2~0|30|二、在凡爾登，跟著叔父長大');
    localStorage.setItem('preview-marks-mesmin',JSON.stringify({example:{h:1,n:'離線筆記'}}));
  });
  cutNetwork=true;await context.setOffline(true);
  await go(page);
  await visible(page,'.bookcard[data-key=mesmin]');
  await page.waitForFunction(()=>document.querySelector('#offlineNotice').textContent.includes('離線'));
  await go(page,'mesmin/#mesmin-c2');
  await visible(page,'#book-mesmin');
  await page.waitForFunction(()=>location.hash==='#mesmin-c2'&&new URLSearchParams(location.search).get('b')==='mesmin');
  assert.equal(await page.evaluate(()=>localStorage.getItem('preview-paper')),'sepia');
  assert.match(await page.evaluate(()=>localStorage.getItem('preview-pos-mesmin')),/30/);
  assert.match(await page.evaluate(()=>localStorage.getItem('preview-marks-mesmin')),/離線筆記/);
  mark('offline shelf and old chapter URL open the saved book and preserve local data');
  await go(page,'?b=adelaide');
  await page.waitForFunction(()=>document.querySelector('#routeMessage').textContent.includes('尚未儲存'));
  assert.equal(await page.locator('#book-adelaide:visible').count(),0);
  cutNetwork=false;await context.setOffline(false);
  await page.locator('#routeRetry').click();
  await visible(page,'#book-adelaide');
  await page.waitForFunction(()=>document.querySelector('#offlineNotice').textContent.includes('已儲存'));
  mark('uncached book has an offline message and can be retried after reconnecting');

  // Test a failed release install and then a valid update without replacing open clients.
  revision=initial+'-broken';brokenInstall=true;
  const updateState=()=>page.evaluate(async()=>{
    const registration=await navigator.serviceWorker.getRegistration();
    await registration.update();
    const pending=registration.installing||registration.waiting;
    if(!pending)return 'missing';
    return new Promise(resolve=>{
      const check=()=>{if(['installed','redundant'].includes(pending.state))resolve(pending.state)};
      pending.addEventListener('statechange',check);check();
    });
  });
  assert.equal(await updateState(),'redundant');
  assert.equal(await page.evaluate(async n=>(await caches.keys()).some(name=>name.endsWith(n)),revision),false);
  assert.equal(await page.evaluate(async n=>(await caches.keys()).some(name=>name.endsWith(n)),initial),true);
  mark('failed update leaves the active release intact and discards its incomplete cache');
  brokenInstall=false;revision=initial+'-next';
  assert.equal(await updateState(),'installed');
  await page.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting);
  await page.waitForFunction(()=>document.querySelector('#offlineNotice').textContent.includes('新版'));
  assert.equal(await page.evaluate(async n=>(await caches.keys()).some(name=>name.endsWith(n)),initial),true);
  await page.close();
  const next=await context.newPage();
  next.on('pageerror',error=>errors.push(error.message));
  await go(next);
  await next.waitForFunction(async n=>{
    const service=navigator.serviceWorker;
    const registration=await service.getRegistration();
    const controller=service.controller;
    if(!controller||controller!==registration?.active||controller.state!=='activated'||registration.waiting)return false;
    const names=await caches.keys();
    if(!names.some(name=>name.endsWith(n))||names.filter(name=>name.includes(':shell:')).length!==1)return false;
    const saved=await caches.open(names.find(name=>name.endsWith(':books')));
    return !(await saved.keys()).some(entry=>entry.url.includes('/mesmin.html'));
  },revision);
  cutNetwork=true;await context.setOffline(true);
  await go(next,'?b=adelaide');
  await visible(next,'#book-adelaide');
  await go(next,'?b=mesmin#mesmin-c2');
  try{await next.waitForFunction(()=>document.querySelector('#routeMessage').textContent.includes('尚未儲存'))}
  catch(error){
    const state=await next.evaluate(()=>({
      route:document.querySelector('#routeMessage').textContent,
      notice:document.querySelector('#offlineNotice').textContent,
      online:navigator.onLine,
      visibleBook:document.querySelector('.book:not([hidden])')?.id||null,
      controller:navigator.serviceWorker.controller?.state
    }));
    throw new Error('Updated offline route: '+JSON.stringify(state),{cause:error});
  }
  assert.equal(await next.evaluate(async()=>{
    const names=await caches.keys(),cache=await caches.open(names.find(n=>n.endsWith(':books')));
    return (await cache.keys()).some(entry=>entry.url.includes('/mesmin.html'));
  }),false);
  cutNetwork=false;await context.setOffline(false);
  await next.locator('#routeRetry').click();await visible(next,'#book-mesmin');
  await next.waitForFunction(()=>document.querySelector('#offlineNotice').textContent.includes('已儲存'));
  assert.deepEqual(errors,[]);
  mark('valid update waits for open tabs, reclaims old shells and revised books while retaining unchanged books');
  // The browser may clear cached resources while retaining the registration.
  await next.evaluate(async()=>{
    const names=await caches.keys();
    await Promise.all(names.filter(name=>name.includes(':shell:')).map(name=>caches.delete(name)));
  });
  await go(next);
  await visible(next,'.bookcard[data-key=mesmin]');
  assert.equal(await next.evaluate(async()=>{
    const names=await caches.keys(),cache=await caches.open(names.find(n=>n.includes(':shell:')));
    return (await cache.keys()).some(entry=>entry.url.endsWith('/index.html'));
  }),true);
  mark('an evicted shell is restored from verified resources when online');
  await context.close();
}finally{
  holdInstall=false;releaseInstall();
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
