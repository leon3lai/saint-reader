
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const root=path.resolve(import.meta.dirname,'..');
const catalog=JSON.parse(fs.readFileSync(path.join(root,'catalog.json'),'utf8'));
const chrome=process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const local=fs.existsSync(chrome)?chrome:undefined;
const server=http.createServer((req,res)=>{
 try{let url=new URL(req.url,'http://localhost');let pathname=decodeURIComponent(url.pathname).replace(/^\/saint-reader\/?/,'');let f=path.resolve(root,pathname||'index.html');
  if(!f.startsWith(root+path.sep)&&f!==root)throw new Error('outside');
  if(fs.statSync(f).isDirectory())f=path.join(f,'index.html');
  const ct={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.css':'text/css; charset=utf-8'}[path.extname(f)]||'application/octet-stream';
  res.writeHead(200,{'Content-Type':ct,'Cache-Control':'no-store'});res.end(fs.readFileSync(f));
 }catch{res.writeHead(404);res.end('not found')}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port+'/saint-reader/';
const browser=await chromium.launch({headless:true,executablePath:local,args:['--disable-background-networking','--mute-audio']});
const summary={checks:[],errors:[]};
const mark=(name)=>{summary.checks.push(name);console.log('PASS',name)};
try{
 const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2});
 // Never use the owner's speakers or account. Voice calls are recorded by a mock.
 await context.addInitScript(()=>{
  window.__utterances=[];
  class U{constructor(text){this.text=text}}
  Object.defineProperty(window,'SpeechSynthesisUtterance',{value:U,configurable:true});
  const s={speaking:false,paused:false,getVoices:()=>[{name:'Test Taiwanese Mandarin',lang:'zh-TW',voiceURI:'mock-tw',localService:true,default:true}],addEventListener(){},cancel(){this.speaking=false},pause(){this.paused=true},resume(){this.paused=false},speak(u){window.__utterances.push({text:u.text,lang:u.lang,rate:u.rate});this.speaking=true;u.onstart?.({})}};
  Object.defineProperty(window,'speechSynthesis',{value:s,configurable:true});
 });
 // Keep offline-ish and no external font, API or telemetry requests.
 await context.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
 const page=await context.newPage(), requested=[];page.setDefaultTimeout(7000);
 page.on('pageerror',e=>summary.errors.push(e.message));
 page.on('request',r=>{if(r.url().includes('/books/'))requested.push(r.url())});
 await page.goto(origin);await page.waitForFunction(()=>document.body.classList.contains('home'));
 assert.equal(await page.locator('.bookcard').count(),7);
 assert.equal(await page.locator('.bookcard').first().getAttribute('data-key'),'mesmin');
 assert.equal(await page.locator('.bookcard[data-key=modestus]').count(),0);
 assert.equal(requested.length,0);mark('home loads seven listed cards, zero biography downloads');
 await page.locator('.bookcard[data-key="adelaide"]').click();
 await page.waitForSelector('#book-adelaide:visible');
 assert.equal(requested.length,1);
 assert.equal(await page.locator('#book-adelaide h1').textContent(),'聖女阿德萊德');
 assert.ok(await page.locator('#dlist a[data-to]').count()>10);
 await page.locator('#openNav').click();assert.equal(await page.locator('#openNav').getAttribute('aria-expanded'),'true');
 await page.locator('#dlist a[data-to="adelaide-c2"]').click();
 await page.waitForTimeout(400);if(await page.locator('#drawer').evaluate(e=>e.classList.contains('on')))await page.locator('#closeNav').click();mark('shelf link, on-demand single book, chapter drawer');
 await page.locator('#openFind').click();await page.locator('#fq').fill('阿德萊德');await page.waitForTimeout(400);assert.ok(await page.locator('#book-adelaide mark').count()>0);
 await page.locator('#fClose').click();mark('in-book search');
 await page.locator('#openNav').click();await page.locator('.dhomebtn').click();await page.waitForFunction(()=>document.body.classList.contains('home'));
 await page.goBack();await page.waitForSelector('#book-adelaide:visible');mark('browser history back and cached book');
 await page.locator('#openNav').click();await page.locator('.dhomebtn').click();await page.waitForFunction(()=>document.body.classList.contains('home'));
 await page.locator('#hq').fill('玫瑰');await page.waitForFunction(()=>document.querySelector('#hits h3')?.textContent.includes('內文搜尋結果'));
 assert.ok(await page.locator('#hits .hit').count()>0);mark('global text search loads listed biographies only on demand');
 await page.locator('#hits .hit').first().click();await page.waitForFunction(()=>document.body.classList.contains('reading'));await page.waitForSelector('#findbar.on');mark('global search hit jumps to the passage');
 for(const entry of catalog.books){
  requested.length=0;await page.goto(origin+'?b='+entry.slug);await page.waitForSelector('#book-'+entry.slug+':visible');
  assert.equal(await page.locator('#book-'+entry.slug+' h1').textContent(),entry.name);
  assert.equal(await page.locator('.book:visible').count(),1);assert.equal(requested.length,1);
  assert.ok(await page.locator('#dlist a[data-to]').count()>0);
  assert.equal(await page.locator('body').evaluate(e=>e.classList.contains('solo')),true);
  assert.equal(await page.locator('#homeMain').isVisible(),false);
  mark('direct book '+entry.slug+' preserves single-book view and TOC');
 }
 await page.goto(origin);await page.waitForFunction(()=>document.body.classList.contains('home'));
 await page.locator('.bookcard[data-key="mesmin"]').click();await page.waitForSelector('#book-mesmin:visible');
 assert.match(await page.locator('#book-mesmin .wrap p').nth(2).textContent(),/聖梅斯曼約於公元470年/);
 await page.locator('#book-mesmin .booknav.top a.next').click();await page.waitForSelector('#book-adelaide:visible');
 await page.locator('#book-adelaide .booknav.top a.prev').click();await page.waitForSelector('#book-mesmin:visible');
 mark('Mesmin first, latest summary and adjacent navigation retained');
 await page.goto(origin+'mesmin/');await page.waitForSelector('#book-mesmin:visible');mark('existing /mesmin/ redirect works');
 await page.locator('#book-mesmin .startlisten').click();
 await page.waitForFunction(()=>window.__utterances.some(u=>u.lang?.startsWith('zh')));
 assert.ok((await page.evaluate(()=>window.__utterances.find(u=>u.lang?.startsWith('zh')).lang)).startsWith('zh'));
 assert.ok(await page.locator('#player').evaluate(e=>e.classList.contains('on')||e.classList.contains('open')));
 mark('TTS invokes Taiwanese speech, mock only (no audio)');
 await page.goto(origin+'?b=adelaide');await page.waitForSelector('#book-adelaide:visible');
 const oldParagraph=page.locator('#book-adelaide .wrap p').filter({hasText:'阿德萊德'}).first();
 const oldPid=await oldParagraph.evaluate(el=>{let h=5381;for(const c of el.textContent.trim().split(''))h=(h*33+c.charCodeAt(0))|0;return(h>>>0).toString(36)});
 await page.evaluate(k=>localStorage.setItem('preview-marks-adelaide',JSON.stringify({[k]:{h:1,n:'原有筆記'}})),oldPid);
 await page.reload();await page.waitForSelector('#book-adelaide:visible');
 assert.ok(await oldParagraph.evaluate(e=>e.classList.contains('hl')&&e.classList.contains('hasnote')));
 mark('legacy highlight and note stored before the refactor restore');
 await page.goto(origin+'?b=mesmin');await page.waitForSelector('#book-mesmin:visible');
 const paragraph=page.locator('#book-mesmin .wrap p').filter({hasText:'聖梅斯曼約於公元470年'}).first();
 await paragraph.scrollIntoViewIfNeeded();await page.waitForTimeout(300);await paragraph.click();
 await page.locator('#tapPop button[data-a=hl]').click();
 assert.ok(await paragraph.evaluate(el=>el.classList.contains('hl')));
 await paragraph.click();await page.locator('#tapPop button[data-a=note]').click();
 await page.locator('#nbT').fill('測試筆記');await page.locator('#nbSave').click();
 assert.ok(await paragraph.evaluate(el=>el.classList.contains('hasnote')));
 await page.reload();await page.waitForSelector('#book-mesmin:visible');
 assert.ok(await paragraph.evaluate(el=>el.classList.contains('hl')&&el.classList.contains('hasnote')));
 mark('saved highlight and note are restored when the lazy-loaded book opens');
 await page.evaluate(()=>localStorage.setItem('preview-pos-mesmin','mesmin-c2~0|30|二、在凡爾登，跟著叔父長大'));
 await page.reload();await page.waitForSelector('#book-mesmin:visible');
 await page.waitForSelector('#toast.on');
 assert.match(await page.locator('#toastT').textContent(),/30%/);
 await page.locator('#tNo').click();mark('existing reading-progress keys still restore the resume prompt');
 await page.locator('#openSet').click();assert.equal(await page.locator('#openSet').getAttribute('aria-expanded'),'true');
 mark('reading-settings panel still opens');

 await page.goto(origin+'?b=unknown-slug');await page.waitForFunction(()=>document.body.classList.contains('home'));mark('unknown slug safely falls back');
 await page.route('**/books/mesmin.html',r=>r.fulfill({status:503,body:'offline'}));
 await page.goto(origin+'?b=mesmin');await page.waitForFunction(()=>document.querySelector('#routeStatus').textContent.includes('無法載入'));assert.equal(await page.locator('#homeMain').isVisible(),true);mark('network failure falls back with visible error');
 await page.unroute('**/books/mesmin.html');
 await page.setViewportSize({width:1280,height:900});await page.goto(origin+'?b=mesmin');await page.waitForSelector('#book-mesmin:visible');
 assert.equal(await page.locator('#book-mesmin').evaluate(e=>e.scrollWidth<=document.documentElement.clientWidth),true);mark('desktop layout has no horizontal overflow');
 assert.equal(summary.errors.length,0,summary.errors.join('\n'));mark('no browser script errors');
}finally{
 await browser.close();await new Promise(r=>server.close(r));
 fs.writeFileSync(path.resolve(root,'..','reader-browser-summary.json'),JSON.stringify(summary,null,2));
}
