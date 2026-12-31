import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {chromium,webkit} from 'playwright-core';
import {buildIndex} from '../scripts/search-index.mjs';

const root=path.resolve(import.meta.dirname,'..');
const engine=process.env.TEST_ENGINE||'chromium';
const chrome=process.env.CHROME_PATH;
const mount='/saint-reader/';
const manifest=fs.readFileSync(path.join(root,'offline-manifest.js'),'utf8');
const prepared=JSON.parse(manifest.slice(manifest.indexOf('{'),manifest.lastIndexOf('}')+1));
const initial=prepared.revision;
const changedBook='books/mesmin.html',changedIndex='search/mesmin.json';
const stableIndex='search/adelaide.json',searchManifest='assets/search-manifest.js';
const oldTerm='聖梅斯曼約於公元470年',newTerm='換版驗證專用新詞';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const originalBook=fs.readFileSync(path.join(root,changedBook),'utf8');
assert.equal(originalBook.split(oldTerm).length,2,'the fixture must replace one published passage');
const changedBookText=originalBook.replace(oldTerm,newTerm);
const changedIndexText=JSON.stringify(buildIndex(changedBookText,'mesmin'))+'\n';
const nextFragments={...prepared.fragments,[changedBook]:sha(changedBookText)};
const nextIndexes={...prepared.indexes,[changedIndex]:sha(changedIndexText)};
const nextSearchText='export const SEARCH_RELEASE = '+JSON.stringify({fragments:nextFragments,indexes:nextIndexes})+';\n';
// Stage the previous shelf for the upgrade, then serve the real listed catalog.
const bytes=fs.readFileSync(path.join(root,'catalog.json'),'utf8');
const catalog=JSON.parse(bytes);
const added=catalog.books.find(b=>b.slug==='dominic-silos');
const previous=JSON.stringify({...catalog,books:catalog.books.map(b=>b===added?{...b,listed:false,cardHtml:''}:b)});
const nextRelease={revision:initial+'-next',shell:{...prepared.shell,'catalog.json':sha(previous),[searchManifest]:sha(nextSearchText)},fragments:nextFragments,indexes:nextIndexes};
const nextFiles=new Map([['catalog.json',previous],[changedBook,changedBookText],[changedIndex,changedIndexText],[searchManifest,nextSearchText],
  ['offline-manifest.js','self.READER_RELEASE = '+JSON.stringify(nextRelease)+';\n']]);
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
    const fixture=revision===nextRelease.revision?nextFiles.get(name):undefined;
    const content=fixture??(name==='offline-manifest.js'?manifest.replace(initial,revision):fs.readFileSync(filename));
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
  await page.waitForFunction(id=>document.querySelector('#verNote').textContent.endsWith(id),initial);
  assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller.scriptURL.endsWith('/saint-reader/sw.js')),true);
  assert.deepEqual(await page.evaluate(async()=>{
    const names=await caches.keys(),cache=await caches.open(names.find(n=>n.endsWith(':books')));
    return (await cache.keys()).map(entry=>new URL(entry.url).pathname);
  }),[mount+'books/mesmin.html']);
  mark('cold shelf reads no books; a book opened before control is saved and acknowledged');

  const indexKeys=tab=>tab.evaluate(async()=>{
    const names=await caches.keys(),cache=await caches.open(names.find(name=>name.endsWith(':indexes')));
    return (await cache.keys()).map(entry=>{const url=new URL(entry.url);return url.pathname+url.search});
  });
  const indexKey=(file,hash)=>mount+file+'?offline='+hash;
  const oldKey=indexKey(changedIndex,prepared.indexes[changedIndex]);
  const stableKey=indexKey(stableIndex,prepared.indexes[stableIndex]);
  const newKey=indexKey(changedIndex,nextIndexes[changedIndex]);
  // A real search fetches indexes on demand without saving other books.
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
  await page.locator('#hq').fill(oldTerm);
  await visible(page,'#hits .hit[data-k=mesmin]');
  const initialKeys=await indexKeys(page);
  assert.ok(initialKeys.includes(oldKey)&&initialKeys.includes(stableKey));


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
  await go(page);
  await visible(page,'#hq');
  await page.locator('#hq').fill(oldTerm);
  await visible(page,'#hits .hit[data-k=mesmin]');
  await page.locator('#hq').fill(newTerm);
  await visible(page,'#shelfEmpty');
  assert.equal(await page.locator('#hits .hit[data-k=mesmin]').count(),0);
  const waitingKeys=await indexKeys(page);
  assert.ok(waitingKeys.includes(oldKey)&&waitingKeys.includes(stableKey)&&!waitingKeys.includes(newKey));
  mark('waiting upgrade keeps the old tab on its matching index');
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
  const activeKeys=await indexKeys(next);
  assert.ok(!activeKeys.includes(oldKey)&&activeKeys.includes(stableKey)&&!activeKeys.includes(newKey));
  cutNetwork=true;await context.setOffline(true);
  await go(next);
  await visible(next,'#hq');
  await next.locator('#hq').fill('阿德萊德');
  await visible(next,'#hits .hit[data-k=adelaide]');
  await next.getByText('部分傳記暫時無法搜尋，請稍後重新搜尋。',{exact:true}).waitFor();
  assert.equal(await next.locator('#hits .hit[data-k=mesmin]').count(),0);
  assert.equal(await next.locator('#shelfEmpty').isVisible(),false);
  mark('updated offline search retains unchanged indexes and reports the changed index missing');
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
  await go(next);
  await visible(next,'#hq');
  await next.locator('#hq').fill(oldTerm);
  await visible(next,'#shelfEmpty');
  assert.equal(await next.locator('#hits .hit[data-k=mesmin]').count(),0);
  await next.locator('#hq').fill(newTerm);
  await next.locator('#hits .hit[data-k=mesmin]').click();
  await visible(next,'#book-mesmin mark.now');
  assert.equal(await next.locator('#book-mesmin mark.now').textContent(),newTerm);
  assert.ok((await indexKeys(next)).includes(newKey));
  mark('reconnected search opens the exact new passage and excludes the obsolete term');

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
  // Same-origin tab stays on a chapter while the shelf accepts a synthetic listing.
  const shelf=await context.newPage();
  await go(shelf);await visible(shelf,'.bookcard[data-key=mesmin]');
  await next.addInitScript(()=>{
    Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class{constructor(text){this.text=text}}});
    Object.defineProperty(window,'speechSynthesis',{value:{
      getVoices:()=>[{name:'測試',lang:'zh-TW',voiceURI:'mock'}],addEventListener(){},pause(){this.paused=true},resume(){this.paused=false},
      cancel(){this.speaking=false},speak(u){if(u.text.trim()){this.speaking=true;u.onstart?.({})}}
    }});
  });
  await go(next,'?b=mesmin#mesmin-c2');await visible(next,'#mesmin-c2');
  await next.locator('#book-mesmin .startlisten').click();
  await next.waitForFunction(()=>speechSynthesis.speaking,null,{timeout:4000});
  await next.evaluate(()=>{
    localStorage.setItem('preview-zoom','1.3');
    localStorage.setItem('preview-marks-mesmin','{}');
  });
  nextFiles.set('catalog.json',bytes);
  nextRelease.shell['catalog.json']=sha(bytes);
  revision=nextRelease.revision=initial+'-listed';
  nextFiles.set('offline-manifest.js','self.READER_RELEASE = '+JSON.stringify(nextRelease)+';');
  await shelf.evaluate(()=>{
    // Count only application checks. WebKit can independently revalidate sw.js.
    const update=ServiceWorkerRegistration.prototype.update;
    window.updateCalls=0;
    ServiceWorkerRegistration.prototype.update=function(){window.updateCalls++;return update.call(this)};
    const now=Date.now();Date.now=()=>now+1000000;
    window.dispatchEvent(new Event('focus'));
  });
  const button=shelf.getByRole('button',{name:'更新書目'});
  await button.waitFor({timeout:10000});
  assert.match(await button.locator('..').textContent(),/新增傳記：聖道明（西洛斯）/);
  assert.equal(await shelf.locator('.bookcard').count(),7);
  const checks=await shelf.evaluate(()=>window.updateCalls);
  assert.ok(checks<=1);
  await shelf.evaluate(()=>{for(let i=0;i<5;i++)window.dispatchEvent(new Event('focus'))});
  await shelf.waitForTimeout(200);
  assert.equal(await shelf.evaluate(()=>window.updateCalls),checks);
  await context.setOffline(true);
  await button.click();
  await shelf.getByRole('button',{name:'重試',exact:true}).waitFor({timeout:3000});
  assert.equal(await shelf.locator('.bookcard').count(),7);
  await context.setOffline(false);
  await shelf.getByRole('button',{name:'重試',exact:true}).click();
  await shelf.waitForSelector('.bookcard[data-key='+added.slug+']',{timeout:12000});
  assert.equal(await shelf.locator('.bookcard').count(),8);
  await shelf.locator('#hq').fill('小狗從她腹中');
  await shelf.locator('#hits .hit[data-k=dominic-silos]').first().click();
  await visible(shelf,'#book-dominic-silos mark.now');
  assert.equal(await shelf.locator('#book-dominic-silos mark.now').first().textContent(),'小狗從她腹中');
  await shelf.waitForFunction(id=>document.querySelector('#verNote').textContent.endsWith(id),revision);
  assert.equal(await next.evaluate(()=>speechSynthesis.speaking&&!speechSynthesis.paused),true);
  await visible(next,'#mesmin-c2');
  assert.deepEqual(await shelf.evaluate(()=>[localStorage.getItem('preview-zoom'),localStorage.getItem('preview-marks-mesmin')]),['1.3','{}']);
  mark('explicit listing update, offline retry, settings and concurrent chapter survive');
  await context.close();
}finally{
  holdInstall=false;releaseInstall();
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
