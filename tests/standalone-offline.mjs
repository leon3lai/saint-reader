import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {chromium,webkit} from 'playwright-core';
import {hash,shellFiles,syncManifests} from '../scripts/offline-manifest.mjs';
import {writeIndex} from '../scripts/search-index.mjs';
import {buildSolo,publishOne} from '../scripts/publish-one.mjs';
import {noteKey} from '../scripts/note-keys.mjs';

const root=path.resolve(import.meta.dirname,'..');
// Optional local paths point to a deployed-main snapshot and a generated standalone slug directory.
const main=process.env.STANDALONE_MAIN;
const mounted='/saint-reader/';
const primary='dominic-silos',secondary='offline-preview-test';
const oldDirectory=process.env.STANDALONE_PREVIOUS||path.join(main||root,primary);
const candidate=process.env.STANDALONE_CANDIDATE;
const engine=process.env.TEST_ENGINE||'chromium';
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'standalone-offline-'));
const updated=path.join(temp,primary);
const bookFile='books/'+primary+'.html';
const marker='離線換版合成測試標記';
const end='— 全文完 —';
const legacy='2hz2g2';
const noteStorage='preview-marks-'+primary;
const positionStorage='preview-pos-'+primary;
const chapter=primary+'-c6';
const log=message=>console.log('PASS standalone '+message);
let cutNetwork=false,newRelease=false,server,browser;

try{
  if(candidate){
    fs.cpSync(candidate,updated,{recursive:true});
  }else{
    const catalog=JSON.parse(fs.readFileSync(path.join(root,primary,'catalog.json')));
    const entry=catalog.books.find(book=>book.slug===primary);
    for(const file of [...shellFiles,bookFile,'search/'+primary+'.json','sw.js']){
      const dest=path.join(temp,file);
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      fs.copyFileSync(path.join(root,file),dest);
    }
    buildSolo(temp,entry);
  }
  const file=path.join(updated,bookFile);
  const previous=fs.readFileSync(file,'utf8');
  assert.equal(previous.split(end).length,2);
  fs.writeFileSync(file,previous.replace(end,marker));
  writeIndex(updated,primary);
  syncManifests(updated,{solo:true});
  const second=path.join(temp,'second');
  const source=Buffer.from('# 合成預覽\n\n## 生平\n\n這是另一個獨立頁面。\n');
  publishOne({root,slug:secondary,source,approvedHash:hash(source),standaloneOnly:true,packageDir:second,
    newPreview:true,write:true,metadata:{slug:secondary,listed:false,name:'合成預覽',english:'Fixture',
      coverLines:['測試'],recap:{[secondary+'-c1']:'章節摘要'}}});
  const dirs={
    [primary]:()=>newRelease?updated:oldDirectory,
    [secondary]:()=>path.join(second,secondary)
  };
  server=http.createServer((request,response)=>{
    if(cutNetwork){request.socket.destroy();return}
    try{
      const url=new URL(request.url,'http://localhost');
      if(!url.pathname.startsWith(mounted)){response.writeHead(404).end();return}
      const route=url.pathname.slice(mounted.length);
      const [slug,...rest]=route.split('/');
      if(!Object.hasOwn(dirs,slug)&&!main){
        response.writeHead(200,{'Content-Type':'text/html'}).end('<title>Outside either standalone</title>');return;
      }
      const directory=Object.hasOwn(dirs,slug)?dirs[slug]():main;
      let file=path.resolve(directory,Object.hasOwn(dirs,slug)?rest.join('/'):route);
      assert.ok(file===directory||file.startsWith(directory+path.sep));
      if(fs.statSync(file).isDirectory())file=path.join(file,'index.html');
      const type={'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json'}[path.extname(file)];
      response.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'}).end(fs.readFileSync(file));
    }catch{response.writeHead(404).end()}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port+mounted;
  browser=engine==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const context=await browser.newContext({reducedMotion:'reduce'});
  context.setDefaultTimeout(15000);
  const open=async(page,slug,id)=>page.goto(origin+slug+'/#'+id,{waitUntil:'domcontentloaded'});
  const shown=(page,id)=>page.locator('#'+id+':visible').waitFor();
  const saved=page=>page.waitForFunction(()=>navigator.serviceWorker.controller&&document.querySelector('#offlineNotice').textContent.includes('已儲存'));
  const prefix=slug=>'saint-reader:'+mounted+slug+'/:';
  const cacheKeys=async(page,slug)=>page.evaluate(async prefix=>{
    const names=(await caches.keys()).filter(name=>name.startsWith(prefix)).sort();
    return Object.fromEntries(await Promise.all(names.map(async name=>{
      const cache=await caches.open(name);
      return [name,(await cache.keys()).map(entry=>entry.url).sort()];
    })));
  },prefix(slug));
  const scopes=page=>page.evaluate(async()=> (await navigator.serviceWorker.getRegistrations()).map(reg=>reg.scope).sort());
  const cachedBook=(caches,slug)=>caches[prefix(slug)+'books'];
  const checkBookScope=async(page,slug)=>{
    assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL),origin+slug+'/sw.js');
    const keys=await cacheKeys(page,slug);
    assert.equal(cachedBook(keys,slug).length,1);
    assert.ok(Object.values(keys).flat().every(url=>url.startsWith(origin+slug+'/')));
    return keys;
  };
  const chapterInView=async(page,id)=>{
    await shown(page,id);
    await page.waitForFunction(id=>{
      const rect=document.getElementById(id)?.getBoundingClientRect();
      return location.hash==='#'+id&&rect?.bottom>0&&rect.top<innerHeight;
    },id);
  };
  const aliasKeys=page=>page.locator('#book-'+primary+' [data-note-key],#book-'+primary+' [data-dominic-note-key]')
    .evaluateAll(elements=>elements.map(el=>el.dataset.noteKey||el.dataset.dominicNoteKey).sort());

  let page=await context.newPage();
  await open(page,primary,chapter);await saved(page);await chapterInView(page,chapter);
  const oldKeys=await checkBookScope(page,primary);
  const aliases=await aliasKeys(page);
  const priorKeys='19zspm2 rfgxam 1ow5q9a x0vtpr xczutf rf4x46 1n3pu3c 1n0y3d 123q9m4 1o1trli 2hz2g2 1f97hs0 1iauc1y 1vp5ua8 4qps47 6338v8 197nko7 gigitk 175hk9u 1rlcg2s xwd8h7 efdyz1'.split(' ');
  const dreamKeys=['192qdti','12z3u9s','175hk9u','14y31e5'];
  const expected=[...new Set([...priorKeys,...dreamKeys])].sort();
  assert.deepEqual(aliases,aliases.length===priorKeys.length?priorKeys.slice().sort():expected);
  const unchangedSelector='#'+chapter+' p:not([class]):not([data-note-key]):not([data-dominic-note-key])';
  const unchangedText=(await page.locator(unchangedSelector).first().textContent()).trim();
  const stable=noteKey(unchangedText);
  assert.ok(!aliases.includes(stable));
  const sampleMarks={[legacy]:{h:1,n:'奧莉亞合成筆記'},[stable]:{h:1,n:'未修改段落合成筆記'}};
  for(const key of dreamKeys)sampleMarks[key]={h:1,n:'夢境段落合成筆記 '+key};
  const position=await page.locator('#'+chapter+' h2').textContent();
  await page.evaluate(({sampleMarks,noteStorage,positionStorage,position,chapter})=>{
    localStorage.setItem(noteStorage,JSON.stringify(sampleMarks));
    localStorage.setItem(positionStorage,chapter+'~0|35|'+position);
    localStorage.setItem('dominic-reader-paper','sepia');
  },{sampleMarks,noteStorage,positionStorage,position,chapter});
  const verifyStorage=async page=>{
    await page.waitForFunction(()=>document.documentElement.dataset.paper==='sepia'&&document.querySelectorAll('.book .hl.hasnote').length===6);
    const updated=await page.getByText(marker,{exact:true}).count();
    assert.deepEqual(await aliasKeys(page),updated?expected:aliases);
    assert.equal(await page.locator('#dominic-silos-s16 + p + p.hl.hasnote').count(),1);
    const marked=page.locator('.book .hl.hasnote');
    assert.equal(await marked.evaluateAll((nodes,legacy)=>nodes.filter(node=>(node.dataset.noteKey||node.dataset.dominicNoteKey)===legacy).length,legacy),1);
    assert.ok((await marked.allTextContents()).some(text=>text.trim()===unchangedText));
    assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),noteStorage),sampleMarks);
    assert.match(await page.evaluate(key=>localStorage.getItem(key),positionStorage),new RegExp(chapter));
  };

  const other=await context.newPage();
  await open(other,secondary,secondary+'-c1');await saved(other);
  const secondKeys=await checkBookScope(other,secondary);
  assert.equal(await other.evaluate(()=>document.documentElement.dataset.paper??null),null);
  assert.deepEqual(await scopes(other),[origin+primary+'/',origin+secondary+'/'].sort());
  const outside=await context.newPage();
  for(const route of [origin,origin+'mesmin/']){
    await outside.goto(route,{waitUntil:'domcontentloaded'});
    assert.equal(await outside.evaluate(()=>!!navigator.serviceWorker.controller),false);
  }
  if(main){
    await outside.goto(origin,{waitUntil:'domcontentloaded'});
    await outside.waitForFunction(()=>document.querySelectorAll('.bookcard').length===8);
  }

  const offline=async value=>{cutNetwork=value;await context.setOffline(value)};
  await page.close();await offline(true);
  page=await context.newPage();
  await open(page,primary,chapter);await chapterInView(page,chapter);await verifyStorage(page);
  await other.reload();await chapterInView(other,secondary+'-c1');
  log('both same-origin scopes reopen offline with isolated caches and no control outside their paths');

  await offline(false);newRelease=true;
  await page.evaluate(async()=>{const reg=await navigator.serviceWorker.getRegistration();await reg.update()});
  await page.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting);
  await offline(true);
  await page.reload();await chapterInView(page,chapter);await verifyStorage(page);
  assert.equal(await page.getByText(marker,{exact:true}).count(),0);
  assert.deepEqual(cachedBook(await cacheKeys(page,primary),primary),cachedBook(oldKeys,primary));
  log('old controlled tab still reads the old offline release while the update waits');

  // Close before reconnect so this retiring client cannot start another update.
  await page.close();await offline(false);
  await other.waitForFunction(async scope=>{
    const reg=await navigator.serviceWorker.getRegistration(scope);
    return reg?.active?.state==='activated'&&!reg.waiting&&!reg.installing;
  },origin+primary+'/');
  // Check cleanup independently of worker state.
  let pruned;
  for(let attempt=0;attempt<100;attempt++){
    pruned=await cacheKeys(other,primary);
    if(cachedBook(pruned,primary)?.length===0&&!Object.keys(oldKeys).filter(name=>name.includes(':shell:')).some(name=>Object.hasOwn(pruned,name)))break;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.deepEqual(cachedBook(pruned,primary),[]);
  assert.equal(Object.keys(pruned).filter(name=>name.includes(':shell:')).length,1);
  assert.deepEqual(await cacheKeys(other,secondary),secondKeys);
  await offline(true);
  page=await context.newPage();
  await open(page,primary,chapter);
  await page.waitForFunction(()=>document.querySelector('#routeMessage').textContent.includes('尚未儲存'));
  assert.equal(await page.locator('#book-'+primary).count(),0);
  await offline(false);
  await page.locator('#routeRetry').click();await saved(page);
  await page.getByText(marker,{exact:true}).waitFor();
  await chapterInView(page,chapter);await verifyStorage(page);
  const replaced=await checkBookScope(page,primary);
  assert.notDeepEqual(cachedBook(replaced,primary),cachedBook(oldKeys,primary));

  await page.close();await offline(true);
  page=await context.newPage();
  await open(page,primary,chapter);
  await page.getByText(marker,{exact:true}).waitFor();
  await chapterInView(page,chapter);await verifyStorage(page);
  await page.goto(origin+primary+'/',{waitUntil:'domcontentloaded'});
  await page.locator('#tGo:visible').waitFor();
  await page.locator('#tGo').click();
  await page.waitForFunction(id=>{
    const rect=document.getElementById(id)?.getBoundingClientRect();
    return rect?.bottom>0&&rect.top<innerHeight;
  },chapter);
  assert.deepEqual(await cacheKeys(other,secondary),secondKeys);
  log('new offline release keeps all 25 legacy keys, six note/highlight marks, paper and saved reading position');
}finally{
  await browser?.close();
  server?.close();
  fs.rmSync(temp,{recursive:true,force:true});
}
