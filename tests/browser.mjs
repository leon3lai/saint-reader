
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { chromium, devices, webkit } from 'playwright-core';
const root=path.resolve(import.meta.dirname,'..');
const catalog=JSON.parse(fs.readFileSync(path.join(root,'catalog.json'),'utf8'));
const chrome=process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const local=fs.existsSync(chrome)?chrome:undefined;
const server=http.createServer((req,res)=>{
 try{let url=new URL(req.url,'http://localhost');let pathname=decodeURIComponent(url.pathname).replace(/^\/saint-reader\/?/,'');let f=path.resolve(root,pathname||'index.html');
  if(!f.startsWith(root+path.sep)&&f!==root)throw new Error('outside');
  if(fs.statSync(f).isDirectory()){
   if(!url.pathname.endsWith('/')){res.writeHead(301,{Location:url.pathname+'/'+url.search});res.end();return}
   f=path.join(f,'index.html');
  }
  const ct={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.css':'text/css; charset=utf-8'}[path.extname(f)]||'application/octet-stream';
  res.writeHead(200,{'Content-Type':ct,'Cache-Control':'no-store'});res.end(fs.readFileSync(f));
 }catch{res.writeHead(404);res.end('not found')}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port+'/saint-reader/';
const engine=process.env.TEST_ENGINE||'chromium';
if(!['chromium','webkit'].includes(engine))throw new Error('TEST_ENGINE must be chromium or webkit');
const browser=engine==='webkit'?await webkit.launch({headless:true}):
 await chromium.launch({headless:true,executablePath:local,args:['--disable-background-networking','--mute-audio']});
const summary={checks:[],errors:[]};
const mark=(name)=>{summary.checks.push(name);console.log('PASS',name)};
try{
 const context=await browser.newContext({...devices[engine==='webkit'?'iPhone 13':'Pixel 7'],reducedMotion:'reduce',serviceWorkers:'block'});
 // Never use the owner's speakers or account. Voice calls are recorded by a mock.
 await context.addInitScript(()=>{
  window.__utterances=[];
  window.__unlockInGesture=[];
  let gesture=false;
  for(const event of ['click','touchend'])document.addEventListener(event,e=>{
   if(e.isTrusted){gesture=true;setTimeout(()=>{gesture=false},0)}
  },true);
  class U{constructor(text){this.text=text}}
  Object.defineProperty(window,'SpeechSynthesisUtterance',{value:U,configurable:true});
  const voices=[
   {name:'Test Mandarin',lang:'zh-TW',voiceURI:'mock-tw',localService:true,default:true},
   {name:'Test Mandarin',lang:'zh-TW',voiceURI:'mock-tw-2',localService:true},
   {name:'Test Mainland Mandarin',lang:'zh-CN',voiceURI:'mock-cn',localService:true},
   {name:'Test Cantonese',lang:'yue-HK',voiceURI:'mock-yue',localService:true},
   {name:'Test English',lang:'en-US',voiceURI:'mock-en',localService:true},
  ];
  const queue=[];
  const s={speaking:false,paused:false,getVoices:()=>voices.slice(),addEventListener(){},cancel(){queue.length=0;this.speaking=false},pause(){this.paused=true},resume(){this.paused=false},speak(u){
   if(!u.text.trim()){window.__unlockInGesture.push(gesture);return;}
   window.__utterances.push({text:u.text,lang:u.lang,rate:u.rate,uri:u.voice?.voiceURI,time:performance.now()});
   queue.push(u);
   if(!this.speaking){this.speaking=true;u.onstart?.({})}
  }};
  window.__endSpeech=()=>{const time=performance.now(),current=queue.shift();s.speaking=queue.length>0;current?.onend?.({});queue[0]?.onstart?.({});return time};
  window.__speechBoundary=index=>queue[0]?.onboundary?.({charIndex:index});
  window.__failSpeech=error=>{const current=queue.shift();queue.length=0;s.speaking=false;current?.onerror?.({error})};
  Object.defineProperty(window,'speechSynthesis',{value:s,configurable:true});
 });
 // Keep offline-ish and no external font, API or telemetry requests.
 await context.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
 const page=await context.newPage(), requested=[], indexRequests=[], scripts=new Set(), releaseRequests=[];page.setDefaultTimeout(10000);
 const go=async suffix=>{await page.goto(origin+suffix);};
 const waitInView=id=>page.waitForFunction(id=>{
  const el=document.getElementById(id),r=el?.getBoundingClientRect();
  return !!r&&r.width>0&&r.top>=0&&r.top<window.innerHeight;
 },id);
 page.on('pageerror',e=>summary.errors.push(e.message));
 page.on('request',r=>{if(r.url().includes('/books/'))requested.push(r.url());if(r.url().includes('/search/'))indexRequests.push(r.url());if(r.url().endsWith('/assets/search-manifest.js'))releaseRequests.push(r.url());if(r.resourceType()==='script')scripts.add(new URL(r.url()).pathname.split('/').at(-1))});
 await page.goto(origin);await page.waitForFunction(()=>document.body.classList.contains('home'));
 assert.equal(await page.locator('.bookcard').count(),8);
 assert.deepEqual(await page.locator('.bookcard').evaluateAll(cards=>cards.map(c=>c.dataset.key)),
   ['dominic-silos','mesmin','adelaide','lucy','scholastica','dorothea','gertrude','japan-martyrs']);
 assert.equal(await page.locator('.bookcard[data-key=modestus]').count(),0);
 assert.equal(requested.length,0);assert.equal(indexRequests.length,0);mark('home loads eight listed cards, zero biography downloads');
 assert.ok(scripts.has('reader-search.js'));
 assert.equal(releaseRequests.length,0);
 for(const file of ['reader-book.js','reader-speech.js','tts-pronunciation.js'])assert.ok(!scripts.has(file),file);
 mark('cold shelf loads the search module without fetching book controls or speech code');
 const lucyCard=page.locator('.bookcard[data-key=lucy] small').last();
 assert.match(await lucyCard.textContent(),/^閱讀時間約 37 分鐘/);
 let resumeBookControls;
 const bookControlsGate=new Promise(resolve=>{resumeBookControls=resolve});
 await page.route('**/assets/reader-book.js',async route=>{await bookControlsGate;await route.continue()},{times:1});
 const opening=Promise.all(['books/adelaide.html','assets/reader-speech.js'].map(file=>
   page.waitForRequest(request=>new URL(request.url()).pathname.endsWith('/'+file))));
 try{
   await page.locator('.bookcard[data-key="adelaide"]').click();
   await opening;
 }finally{resumeBookControls()}
 await page.waitForSelector('#book-adelaide:visible');
 mark('first book starts its fragment and speech dependency without waiting for the controls response');
 assert.equal(requested.length,1);
 assert.equal(await page.locator('#book-adelaide h1').textContent(),'聖女阿德萊德');
 assert.ok(await page.locator('#dlist a[data-to]').count()>10);
 await page.locator('#openNav').click();assert.equal(await page.locator('#openNav').getAttribute('aria-expanded'),'true');
 await page.locator('#dlist a[data-to="adelaide-c2"]').click();
 await page.waitForTimeout(400);if(await page.locator('#drawer').evaluate(e=>e.classList.contains('on')))await page.locator('#closeNav').click();mark('shelf link, on-demand single book, chapter drawer');
 await page.locator('#openFind').click();await page.locator('#fq').fill('阿德萊德');await page.waitForTimeout(400);assert.ok(await page.locator('#book-adelaide mark').count()>0);
 await page.locator('#fClose').click();mark('in-book search');
 await page.evaluate(()=>{
  const section=document.createElement('section');section.id='search-fixture';
  section.innerHTML='<p>唯一測<em>試詞</em>甲，唯一測<em>試詞</em>乙。</p><p>邊界上半</p><p>邊界下半</p><blockquote><p>巢狀<em>精準</em>詞。</p></blockquote><div class="card"><p>卡片<em>精準</em>詞。</p></div><div class="toc"><p>隱藏精準詞</p></div>';
  document.querySelector('#book-adelaide .wrap').append(section);
 });
 await page.locator('#openFind').click();
 await page.locator('#fq').fill('唯一測試詞');
 await page.waitForFunction(()=>document.querySelector('#fcount').textContent==='1 / 2');
 assert.equal(await page.locator('#search-fixture mark').count(),4);
 assert.equal(await page.locator('#search-fixture mark.now').count(),2);
 assert.equal((await page.locator('#search-fixture mark.now').allTextContents()).join(''),'唯一測試詞');
 await page.locator('#fNext').click();
 assert.equal(await page.locator('#fcount').textContent(),'2 / 2');
 assert.equal(await page.locator('#search-fixture mark.now').count(),2);
 await page.locator('#fPrev').click();
 assert.equal(await page.locator('#fcount').textContent(),'1 / 2');
 await page.locator('#fq').fill('上半邊界下半');
 await page.waitForFunction(()=>document.querySelector('#fcount').textContent==='0 筆');
 await page.locator('#fq').fill('精準詞');
 await page.waitForFunction(()=>document.querySelector('#fcount').textContent==='1 / 2');
 assert.equal(await page.locator('#search-fixture blockquote mark').count(),2);
 assert.equal(await page.locator('#search-fixture .card mark').count(),2);
 assert.equal(await page.locator('#search-fixture .toc mark').count(),0);
 await page.locator('#fClose').click();
 await page.evaluate(()=>document.getElementById('search-fixture').remove());
 mark('inline search hits group once, navigate once and respect independent blocks');

 await page.locator('#openNav').click();await page.locator('.dhomebtn').click();await page.waitForFunction(()=>document.body.classList.contains('home'));
 await page.goBack();await page.waitForSelector('#book-adelaide:visible');mark('browser history back and cached book');
 await page.locator('#openNav').click();await page.locator('.dhomebtn').click();await page.waitForFunction(()=>document.body.classList.contains('home'));
 assert.equal(releaseRequests.length,0,'shelf and in-book search do not need the cross-book release');
 await page.route('**/assets/search-manifest.js',route=>route.fulfill({status:503,body:''}),{times:1});
 await page.locator('#hq').fill('玫瑰');
 await page.waitForFunction(()=>document.querySelector('#hits').textContent.includes('部分傳記暫時無法搜尋'));
 assert.equal(releaseRequests.length,1);
 assert.equal(indexRequests.length,0);
 await page.locator('#hq').fill('');
 await page.route('**/search/adelaide.json',async route=>{
  const response=await route.fetch();
  await route.fulfill({response,body:'{}'});
 });
 await page.locator('#hq').fill('玫瑰');
 await page.waitForFunction(()=>document.querySelector('#hits').textContent.includes('部分傳記暫時無法搜尋'));
 assert.equal(await page.locator('#shelfEmpty').isVisible(),false);
 assert.equal(releaseRequests.length,2,'the next query retries one shared release request');
 await page.unroute('**/search/adelaide.json');
 await page.locator('#hq').fill('');
 await page.waitForTimeout(300);
 mark('index version mismatch reports incomplete results');
 await page.locator('#hq').fill('玫瑰');await page.waitForFunction(()=>document.querySelector('#hits h3')?.textContent.includes('內文搜尋結果'));
 assert.ok(await page.locator('#hits .hit').count()>0);
 const firstKey=await page.locator('#hits .hit').first().getAttribute('data-k');
 const firstIndex=Number(await page.locator('#hits .hit').first().getAttribute('data-ix'));
 const expectedText=await page.evaluate(async({key,ix})=>(await (await fetch('search/'+key+'.json')).json()).entries.find(item=>item[0]===ix)[1],{key:firstKey,ix:firstIndex});

 assert.deepEqual([...new Set(indexRequests.map(url=>new URL(url).pathname.split('/').at(-1)))].sort(),catalog.books.filter(b=>b.listed).map(b=>b.slug+'.json').sort());
 assert.deepEqual([...new Set(requested.map(url=>new URL(url).pathname.split('/').at(-1)))],['adelaide.html']);
 mark('global text search fetches indexes without opening other biographies');
 const clearedImmediately=await page.evaluate(()=>{
   const hq=document.getElementById('hq');hq.value='';hq.dispatchEvent(new Event('input',{bubbles:true}));
   return document.getElementById('hits').hidden&&!document.querySelector('#hits .hit');
 });
 assert.ok(clearedImmediately,'outdated search hits must disappear before debounce');
 await page.waitForFunction(()=>document.getElementById('shelfTitle').textContent==='書目');
 await page.locator('#hq').fill('玫瑰');await page.waitForFunction(()=>document.querySelector('#hits h3')?.textContent.includes('內文搜尋結果'));
 mark('changing search immediately invalidates older clickable results');
 await page.locator('#hits .hit').first().click();await page.waitForFunction(()=>document.body.classList.contains('reading'));await page.waitForSelector('#findbar.on');assert.ok(await page.locator('.book:not([hidden]) mark.now').count());
 const markedText=await page.locator('.book:not([hidden]) mark.now').evaluate(el=>el.closest('.wrap p,.wrap li,.wrap h2,.wrap h3,.wrap h4,.wrap dt,.wrap dd,.wrap blockquote,.wrap .card')?.textContent);
 assert.equal(markedText,expectedText);
 mark('global search hit jumps to the exact indexed passage');
 await page.locator('#fClose').click();
 await page.locator('#openNav').click();await page.locator('.dhomebtn').click();
 await page.waitForFunction(()=>document.body.classList.contains('home'));
 await page.evaluate(({key,ix})=>{
  const book=document.getElementById('book-'+key);
  const target=book.querySelectorAll('.wrap p,.wrap li,.wrap h2,.wrap h3,.wrap h4,.wrap dt,.wrap dd,.wrap blockquote,.wrap .card')[ix];
  target.append(document.createTextNode('（版本差異）'));
 },{key:firstKey,ix:firstIndex});
 await page.locator('#hq').fill('玫瑰');
 await page.waitForSelector('#hits .hit:visible');
 await page.locator('#hits .hit').first().click();
 await page.waitForFunction(()=>document.getElementById('routeMessage').textContent.includes('版本不一致'));
 await page.locator('#openFind').click();
 await page.locator('#fq').fill('玫瑰');
 await page.waitForFunction(()=>document.querySelector('.book:not([hidden]) mark.now'));
 mark('version mismatch is visible and the opened book remains searchable');

 for(const entry of catalog.books){
  for(const [label,suffix,solo,chapter] of [
   ['book hash','#'+entry.slug,false,false],
   ['direct book','?b='+entry.slug,true,false],
   ['direct book with hash','?b='+entry.slug+'#'+entry.slug,true,false],
   ['legacy redirect',entry.slug+'/',true,false],
   ['query chapter link','?b='+entry.slug+'#'+entry.slug+'-c2',true,true],
   ['shelf chapter link','#'+entry.slug+'-c2',false,true],
   ['legacy redirect with chapter',entry.slug+'/#'+entry.slug+'-c2',true,true],
  ]){
   // Open a fresh document even for hash-only variants.
   await page.goto('about:blank');
   requested.length=0;await go(suffix);await page.waitForSelector('#book-'+entry.slug+':visible');
   assert.equal(await page.locator('#book-'+entry.slug+' h1').textContent(),entry.name);
   if(entry.slug==='lucy'&&label==='direct book'){
    assert.match(await page.locator('#book-lucy .cover .time').textContent(),/閱讀時間約 37 分鐘$/);
    mark('Lucy shelf and cover both show 37 minutes');
   }
   assert.equal(await page.locator('.book:visible').count(),1);
   assert.equal(requested.length,1);
   assert.ok(await page.locator('#dlist a[data-to]').count()>0);
   assert.equal(await page.locator('body').evaluate(e=>e.classList.contains('solo')),solo);
   if(chapter){await waitInView(entry.slug+'-c2');assert.equal(new URL(page.url()).hash,'#'+entry.slug+'-c2');}
   mark(label+' '+entry.slug);
  }
 }
 await go('preview/');await page.waitForSelector('.bookcard[data-key=mesmin]:visible');
 mark('legacy /preview/ opens the shelf');
 await go('mesmin');await page.waitForSelector('#book-mesmin:visible');
 mark('legacy direct URL also works without a trailing slash');
 await go('?b=dominic-silos#dominic-silos-s15');await page.waitForSelector('#book-dominic-silos:visible');await waitInView('dominic-silos-s15');
 mark('direct Dominic subsection opens above saved reading position');
 await page.goto(origin);await page.waitForFunction(()=>document.body.classList.contains('home'));
 await page.locator('.bookcard[data-key="mesmin"]').click();await page.waitForSelector('#book-mesmin:visible');
 assert.match(await page.locator('#book-mesmin .wrap p').nth(2).textContent(),/聖梅斯曼約於公元470年/);
 await page.locator('#book-mesmin .booknav.top a.next').click();await page.waitForSelector('#book-adelaide:visible');
 await page.locator('#book-adelaide .booknav.top a.prev').click();await page.waitForSelector('#book-mesmin:visible');
 await page.locator('#book-mesmin .booknav.top a.prev').click();await page.waitForSelector('#book-dominic-silos:visible');
 await page.locator('#book-dominic-silos .booknav.top a.next').click();await page.waitForSelector('#book-mesmin:visible');
 mark('Dominic, Mesmin and Adelaide retain reciprocal navigation');
 const quote=page.locator('#book-mesmin blockquote').first();
 assert.ok(await quote.count(),'fixture includes dialogue');
 assert.equal(await quote.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
 const activeQuoteBackground=await quote.evaluate(el=>{el.classList.add('speaking');const c=getComputedStyle(el).backgroundColor;el.classList.remove('speaking');return c});
 assert.notEqual(activeQuoteBackground,'rgba(0, 0, 0, 0)');
 mark('dialogue has a border but no static highlight, unlike active speech');
 await page.goto(origin+'mesmin/');await page.waitForSelector('#book-mesmin:visible');mark('existing /mesmin/ redirect works');
 await page.locator('#book-mesmin .startlisten').click();
 await page.waitForFunction(()=>window.__utterances.some(u=>u.lang?.startsWith('zh')));
 assert.ok((await page.evaluate(()=>window.__utterances.find(u=>u.lang?.startsWith('zh')).lang)).startsWith('zh'));
 assert.ok(await page.locator('#player').evaluate(e=>e.classList.contains('on')||e.classList.contains('open')));
 mark('TTS invokes Taiwanese speech, mock only (no audio)');
 for(const file of ['reader-book.js','reader-speech.js','tts-pronunciation.js'])assert.ok(scripts.has(file),file);
 assert.deepEqual(await page.evaluate(()=>window.__unlockInGesture),[true]);
 mark('direct book has speech ready and unlocks during the first trusted gesture');
 const failedSpeech=async pattern=>{
   await page.locator('#tNow:visible').waitFor();
   assert.match(await page.locator('#tNow').textContent(),pattern);
   assert.equal(await page.locator('.book .speaking').count(),0);
   assert.equal(await page.locator('#tPlay').getAttribute('aria-label'),'播放');
 };
 await page.evaluate(()=>window.__failSpeech('synthesis-failed'));
 await failedSpeech(/朗讀已中斷/);
 await page.evaluate(()=>{
   window.restoreVoices=speechSynthesis.getVoices;
   speechSynthesis.getVoices=()=>[{lang:'en-US',name:'English'}];
 });
 await page.locator('#tPlay').click();
 await failedSpeech(/沒有可用的中文語音/);
 const countBeforeRetry=await page.evaluate(()=>window.__utterances.length);
 await page.evaluate(()=>{speechSynthesis.getVoices=window.restoreVoices});
 await page.locator('#tPlay').click();
 await page.waitForFunction(n=>window.__utterances.length>n,countBeforeRetry);
 await page.locator('.book .speaking').waitFor();
 await page.evaluate(()=>window.__failSpeech('not-allowed'));
 await failedSpeech(/允許瀏覽器/);
 mark('collapsed player shows errors, clears highlighting and retries after a Chinese voice appears');
 await go('?b=dominic-silos#dominic-silos-s15');await page.waitForSelector('#book-dominic-silos:visible');await waitInView('dominic-silos-s15');
 const speechOptions=await page.locator('#tVoice').evaluate(el=>el._vs.map(v=>v.voiceURI));
 assert.deepEqual(speechOptions,['mock-tw','mock-tw-2','mock-cn','mock-yue']);
 mark('all Chinese voice identities stay selectable, including duplicate names');
 const paragraphWithName=page.locator('#dominic-silos-s15 + p');
 await paragraphWithName.tap();
 await page.locator('#tapPop [data-a=say]').tap();
 await page.waitForFunction(()=>window.__utterances.some(u=>u.text.includes('（Cozcorrita）')));
 const endOfName=await page.evaluate(()=>window.__endSpeech());
 await page.waitForFunction(()=>window.__utterances.some(u=>u.text.includes('（Serván）')));
 const nextName=await page.evaluate(()=>window.__utterances.find(u=>u.text.includes('（Serván）')));
 assert.ok(nextName.time-endOfName>=135,'name pause was '+(nextName.time-endOfName)+' ms');
 mark('Latin-script parenthesis is spoken with the 150 ms interval before continuing');
 await page.locator('#tMore').tap();
 await page.locator('#tVoice').selectOption('3');
 await page.locator('#tFast').tap();
 await page.waitForFunction(()=>window.__utterances.some(u=>u.uri==='mock-yue'&&u.rate===1.15));
 assert.equal(await page.evaluate(()=>localStorage.getItem('preview-tts-voice')),'mock-yue');
 mark('voice and rate changes apply during playback and are saved');
 await page.locator('#tClose').tap();
 await go('?b=dominic-silos#dominic-silos-c6');await page.waitForSelector('#book-dominic-silos:visible');await waitInView('dominic-silos-c6');
 const speechParagraph=page.locator('#dominic-silos-c6 p').first();
 await speechParagraph.tap();await page.locator('#tapPop [data-a=say]').tap();
 await page.waitForFunction(()=>window.__utterances.some(u=>u.text.includes('西洛斯擔任')));
 const spoken=await page.evaluate(()=>{window.__speechBoundary(17);return window.__utterances.find(u=>u.text.includes('西洛斯擔任'))});
 await page.locator('#tPlay').tap();assert.equal(await page.locator('#tPlay').getAttribute('aria-label'),'播放');
 const resumeFrom=await page.evaluate(()=>window.__utterances.length);
 await page.locator('#tPlay').tap();await page.waitForFunction(n=>window.__utterances.length>n,resumeFrom);
 const resumed=await page.evaluate(n=>window.__utterances[n],resumeFrom);
 assert.ok(resumed.text.length<spoken.text.length&&spoken.text.endsWith(resumed.text));
 assert.equal(resumed.uri,'mock-yue');assert.equal(resumed.rate,1.15);
 mark('pause/resume continues at a word boundary with saved voice and speed');
 // An interruption after a successful sentence must never silently skip the current part.
 await page.evaluate(()=>window.__failSpeech('interrupted'));
 await page.waitForFunction(()=>document.getElementById('tNow').textContent.includes('朗讀已中斷'));
 assert.equal(await page.locator('#tPlay').getAttribute('aria-label'),'播放');
 const retryFrom=await page.evaluate(()=>window.__utterances.length);
 await page.locator('#tPlay').tap();await page.waitForFunction(n=>window.__utterances.length>n,retryFrom);
 const recovered=await page.evaluate(n=>window.__utterances[n],retryFrom);
 assert.equal(recovered.text,resumed.text,'no boundary after resume: replay the same part');
 assert.equal(recovered.uri,resumed.uri);
 mark('unexpected audio interruption pauses and retries the same text on a user tap');
 // Exercise real glyph rectangles in a long paragraph with inline markup.
 await go('?b=dominic-silos#dominic-silos-c6');await page.waitForSelector('#book-dominic-silos:visible');
 await page.setViewportSize({width:350,height:550});
 await page.locator('#book-dominic-silos .startlisten').click();
 await page.waitForFunction(()=>window.__utterances.length>0);
 await page.locator('#tPlay').click();
 await page.evaluate(()=>{window.__utterances.length=0});
 const followFixture=page.locator('#dominic-silos-c6 p').first();
 const fixtureText='春風輕拂山間庭院'.repeat(16)+'。';
 await followFixture.evaluate((el,text)=>{
  el.id='follow-fixture';
  el.style.cssText='font-size:calc(40px * var(--z));max-width:250px';
  const span=document.createElement('span');span.textContent=text.slice(0,1);
  el.replaceChildren(span,document.createTextNode(text.slice(1)));
 },fixtureText);
 const startGlyph=followFixture.locator('span');
 // Open the player first, then choose a paragraph directly in the reading view.
 await startGlyph.evaluate(async el=>{
  const top=el.getBoundingClientRect().top+scrollY-190;
  scrollTo({top,behavior:'instant'});
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 });
 const startBox=await startGlyph.boundingBox();
 assert.ok(startBox&&startBox.y>=65&&startBox.y<300,'start glyph is in the reading area');
 await page.mouse.click(startBox.x+startBox.width/2,startBox.y+startBox.height/2);
 await page.waitForFunction(()=>window.__utterances[0]?.text.startsWith('春風輕拂山間庭院'));
 const glyphInView=(index)=>page.waitForFunction(i=>{
  const el=document.querySelector('#follow-fixture'),range=document.createRange();
  const node=i===0?el.firstChild.firstChild:el.lastChild,offset=i===0?0:i-1;
  range.setStart(node,offset);range.setEnd(node,offset+1);
  const r=range.getBoundingClientRect(),v=visualViewport;
  const top=Math.max(v?.offsetTop||0,document.querySelector('.topbar').getBoundingClientRect().bottom);
  const bottom=Math.min((v?.offsetTop||0)+(v?.height||innerHeight),document.querySelector('#player').getBoundingClientRect().top);
  return r.height>0&&r.top>=top&&r.bottom<=bottom;
 },index);
 await glyphInView(0);
 for(const i of [1,19,38,58]){
  await page.evaluate(i=>window.__speechBoundary(i),i);
  try{await glyphInView(i)}catch(error){
   const geometry=await startGlyph.evaluate(el=>({scrollY,paragraphTop:el.parentElement.getBoundingClientRect().top,playerTop:document.querySelector('#player').getBoundingClientRect().top,followPaused:!document.querySelector('#tReturn').hidden}));
   throw new Error('Glyph '+i+' did not follow: '+JSON.stringify(geometry),{cause:error});
  }
 }
 await page.waitForTimeout(300);
 await page.emulateMedia({reducedMotion:'no-preference'});
 const landing=await page.evaluate(async()=>{
  const range=document.createRange(),node=document.querySelector('#follow-fixture').lastChild;
  const frames=[];
  window.__speechBoundary(1);
  const start=performance.now();
  while(performance.now()-start<350){
    await new Promise(requestAnimationFrame);
    frames.push(scrollY);
  }
  range.setStart(node,0);range.setEnd(node,1);
  const r=range.getBoundingClientRect(),top=document.querySelector('.topbar').getBoundingClientRect().bottom+6;
  const bottom=document.querySelector('#player').getBoundingClientRect().top-6;
  return {steps:new Set(frames).size,ratio:((r.top+r.bottom)/2-top)/(bottom-top),gap:bottom-r.bottom,line:parseFloat(getComputedStyle(node.parentElement).lineHeight)};
 });
 console.log('follow landing',landing);
 assert.ok(landing.steps>=3&&landing.ratio>.34&&landing.ratio<.51&&landing.gap>=landing.line);
 const settled=await page.evaluate(()=>scrollY);
 await page.evaluate(()=>[2,3,4].forEach(i=>window.__speechBoundary(i)));
 await page.waitForTimeout(250);
 assert.equal(await page.evaluate(()=>scrollY),settled);
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.evaluate(()=>[19,38,58].forEach(i=>window.__speechBoundary(i)));
 await glyphInView(58);
 const reduced=await page.evaluate(()=>scrollY);
 await page.waitForTimeout(250);
 assert.equal(await page.evaluate(()=>scrollY),reduced);
 await page.emulateMedia({reducedMotion:'no-preference'});
 mark('large inline paragraph follows actual glyphs through the first utterance');
 const beforeZoom=await page.locator('#zv').textContent();
 const savedZoom=await page.evaluate(()=>localStorage.getItem('preview-zoom'));
 await page.locator('#openSet').click();
 await page.locator('#zl').click();
 await page.locator('#closeSet').click();
 await page.waitForFunction(before=>document.querySelector('#zv').textContent!==before,beforeZoom);
 await page.waitForTimeout(280);
 assert.equal(await page.locator('#tReturn').isHidden(),true,'reader settings must keep following the current glyph');
 await glyphInView(58);
 mark('using the real text zoom control keeps the speaking glyph visible without pausing');

 const manualOrigin=await page.evaluate(()=>scrollY);
 if(engine==='webkit'){
   // Playwright does not expose wheel input for its mobile WebKit profile.
   await page.evaluate(()=>{
    document.querySelector('#follow-fixture').dispatchEvent(new Event('touchmove',{bubbles:true}));
    scrollBy({top:-500,behavior:'instant'});
   });
 }else{
   await page.mouse.move(170,180);
   await page.mouse.wheel(0,-500);
 }
 await page.locator('#tReturn').waitFor({state:'visible'});
 await page.waitForTimeout(250);
 const manualPosition=await page.evaluate(()=>scrollY);
 await page.evaluate(()=>window.__speechBoundary(59));
 await page.waitForTimeout(3200);
 assert.equal(await page.evaluate(()=>scrollY),manualPosition);
 await page.evaluate(y=>scrollTo({top:y,behavior:'instant'}),manualOrigin);
 await glyphInView(59);
 await page.locator('#tReturn').waitFor({state:'hidden'});
 await page.evaluate(()=>window.__speechBoundary(1));
 await page.locator('#tReturn').waitFor({state:'visible'});
 assert.equal(await page.evaluate(()=>scrollY),manualOrigin);
 await page.evaluate(()=>window.__speechBoundary(59));
 await page.evaluate(y=>scrollTo({top:y,behavior:'instant'}),manualPosition);
 await page.locator('#tReturn').waitFor({state:'visible'});
 await page.locator('#tReturn').tap();await glyphInView(59);
 mark('manual scroll stays detached and return restores the current glyph');
 await page.evaluate(()=>window.__endSpeech());
 await glyphInView(60);
 await followFixture.evaluate(el=>el.style.fontSize='21px');
 await glyphInView(60);
 await glyphInView(119);
 await glyphInView(60);
 mark('without boundaries the entire utterance stays visible when it fits');
 await page.setViewportSize({width:610,height:360});
 await followFixture.evaluate(el=>el.style.fontSize='46px');
 await page.locator('#tMore').tap();
 await page.evaluate(()=>window.__speechBoundary(42));
 await glyphInView(102);
 assert.equal(await page.locator('#tReturn').isHidden(),true);
 mark('second utterance remains visible after landscape, larger type and player expansion');
 await page.evaluate(()=>document.activeElement?.blur());
 await page.waitForTimeout(300);
 await page.keyboard.press('PageUp');
 // Mobile engines may dispatch PageUp without moving the document.
 // Advance the speech beyond the visible line while keyboard takeover is active.
 await page.evaluate(()=>window.__speechBoundary(57));
 await page.locator('#tReturn').waitFor({state:'visible'});
 await page.waitForTimeout(400);
 await page.locator('#tReturn').click();
 await glyphInView(117);
 mark('a manual keyboard scroll pauses following, and return restores the current glyph');
 await page.evaluate(value=>{
   if(value===null)localStorage.removeItem('preview-zoom');
   else localStorage.setItem('preview-zoom',value);
 },savedZoom);


 await page.setViewportSize({width:390,height:844});
 await page.goto(origin+'?b=adelaide');await page.waitForSelector('#book-adelaide:visible');
 const oldParagraph=page.locator('#book-adelaide .wrap p').filter({hasText:'阿德萊德'}).first();
 const oldPid=await oldParagraph.evaluate(el=>{let h=5381;for(const c of el.textContent.trim().split(''))h=(h*33+c.charCodeAt(0))|0;return(h>>>0).toString(36)});
 await page.evaluate(k=>localStorage.setItem('preview-marks-adelaide',JSON.stringify({[k]:{h:1,n:'原有筆記'}})),oldPid);
 await page.reload();await page.waitForSelector('#book-adelaide:visible');
 assert.ok(await oldParagraph.evaluate(e=>e.classList.contains('hl')&&e.classList.contains('hasnote')));
 mark('legacy highlight and note stored before the refactor restore');
 await page.goto(origin+'?b=mesmin');await page.waitForSelector('#book-mesmin:visible');
 const paragraph=page.locator('#book-mesmin .wrap p').filter({hasText:'聖梅斯曼約於公元470年'}).first();
 await paragraph.scrollIntoViewIfNeeded();await page.waitForTimeout(300);await paragraph.tap();
 await page.locator('#tapPop button[data-a=hl]').tap();
 assert.ok(await paragraph.evaluate(el=>el.classList.contains('hl')));
 await paragraph.tap();await page.locator('#tapPop button[data-a=note]').tap();
 await page.locator('#nbT').fill('測試筆記');await page.locator('#nbSave').click();
 assert.ok(await paragraph.evaluate(el=>el.classList.contains('hasnote')));
 await page.reload();await page.waitForSelector('#book-mesmin:visible');
 assert.ok(await paragraph.evaluate(el=>el.classList.contains('hl')&&el.classList.contains('hasnote')));
 mark('saved highlight and note are restored when the lazy-loaded book opens');
 await page.evaluate(()=>localStorage.setItem('preview-pos-mesmin','mesmin-c2~0|30|二、在凡爾登，跟著叔父長大'));
 await page.reload();await page.waitForSelector('#book-mesmin:visible');
 await page.waitForSelector('#toast.on');
 assert.match(await page.locator('#toastT').textContent(),/30%/);
 await page.locator('#tGo').tap();await waitInView('mesmin-c2');mark('existing reading-progress keys resume at the saved chapter');
 await page.locator('#openSet').click();assert.equal(await page.locator('#openSet').getAttribute('aria-expanded'),'true');
 await page.locator('#zl').tap();
 await page.locator('#papers button[data-p=sepia]').tap();
 assert.equal(await page.locator('html').getAttribute('data-paper'),'sepia');
 const zoom=await page.locator('#zv').textContent();
 await page.reload();await page.waitForSelector('#book-mesmin:visible');
 assert.equal(await page.locator('html').getAttribute('data-paper'),'sepia');
 assert.equal(await page.locator('#zv').textContent(),zoom);
 mark('tap changes reading zoom and paper, both survive reopening');
 for(const width of [320,390,844]){
  await page.setViewportSize({width,height:width===844?390:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),String(width));
  mark('mobile viewport has no horizontal overflow at '+width+' px');
 }
 await page.setViewportSize({width:390,height:844});
 const swipe=async (start,end)=>page.evaluate(({start,end})=>{
  const surface=document.querySelector('.book:not([hidden]) .wrap h2');
  for(const [type,x] of [['touchstart',start],['touchmove',end],['touchend',end]]){
   const event=new Event(type,{bubbles:true,cancelable:true});
   const point={clientX:x,clientY:250};
   Object.defineProperty(event,'touches',{value:type==='touchend'?[]:[point]});
   Object.defineProperty(event,'changedTouches',{value:[point]});
   surface.dispatchEvent(event);
  }
 },{start,end});
 await swipe(60,320);
 assert.equal(await page.locator('#openNav').getAttribute('aria-expanded'),'true');
 await page.locator('#closeNav').tap();
 await swipe(320,60);
 assert.equal(await page.locator('#openSet').getAttribute('aria-expanded'),'true');
 await page.keyboard.press('Escape');
 mark('simulated horizontal touch gestures open the chapter drawer and settings');

 await page.goto(origin+'?b=unknown-slug');await page.waitForFunction(()=>document.body.classList.contains('home'));mark('unknown slug safely falls back');
 await page.route('**/books/mesmin.html',r=>r.fulfill({status:503,body:'offline'}));
 await go('?b=mesmin#mesmin-c2');await page.waitForFunction(()=>document.querySelector('#routeMessage').textContent.includes('無法載入'));
 assert.ok(await page.locator('#homeMain').isVisible());mark('network failure falls back with visible error');
 const originalLoad=await page.evaluate(()=>performance.timeOrigin);
 await page.unroute('**/books/mesmin.html');
 await page.locator('#routeRetry').tap();await page.waitForSelector('#book-mesmin:visible');await waitInView('mesmin-c2');
 assert.equal(await page.evaluate(()=>performance.timeOrigin),originalLoad);
 assert.equal(await page.locator('body').evaluate(e=>e.classList.contains('solo')),true);
 mark('retry reopens the original chapter and single-book view without reload');
 await page.route('**/books/mesmin.html',r=>r.fulfill({body:'<main class="book" id="book-mesmin" data-key="mesmin"><template class="navtpl"></template><script type="application/json" class="recapdata">{</script></main>'}));
 await go('?b=mesmin');await page.locator('#routeRetry').waitFor({state:'visible'});
 assert.equal(await page.locator('#book-mesmin').count(),0);
 await page.unroute('**/books/mesmin.html');await page.locator('#routeRetry').tap();await page.waitForSelector('#book-mesmin:visible');
 mark('malformed book is rejected before insertion, then can be retried');
 await page.route('**/catalog.json',r=>r.fulfill({status:503,body:'offline'}));
 await go('');await page.locator('#routeRetry').waitFor({state:'visible'});
 assert.match(await page.locator('#routeMessage').textContent(),/書目暫時無法載入/);
 await page.unroute('**/catalog.json');
 await page.locator('#routeRetry').tap();await page.waitForSelector('.bookcard[data-key=mesmin]:visible');
 assert.equal(await page.locator('.bookcard').count(),8);
 mark('catalog server failure can recover without reloading or duplicating cards');
 await page.route('**/books/adelaide.html',async r=>{await new Promise(resolve=>setTimeout(resolve,650));await r.continue();});
 await go('');await page.waitForSelector('.bookcard[data-key=mesmin]:visible');
 await page.locator('.bookcard[data-key=adelaide]').tap();
 await page.waitForFunction(()=>document.querySelector('#routeMessage').textContent.includes('阿德萊德'));
 await page.locator('.bookcard[data-key=mesmin]').tap();
 await page.waitForSelector('#book-mesmin:visible');await page.waitForSelector('#book-adelaide',{state:'attached'});
 assert.ok(await page.locator('#book-mesmin').isVisible());assert.ok(!await page.locator('#book-adelaide').isVisible());
 await page.unroute('**/books/adelaide.html');
 mark('late response cannot replace the newer book selection');
 await page.setViewportSize({width:1280,height:900});await page.goto(origin+'?b=mesmin');await page.waitForSelector('#book-mesmin:visible');
 assert.equal(await page.locator('#book-mesmin').evaluate(e=>e.scrollWidth<=document.documentElement.clientWidth),true);mark('desktop layout has no horizontal overflow');
 // Start cold so the test measures concurrent downloads rather than cached indexes.
 const slow=await context.newPage(),slowRequests=new Map(),slowBooks=[];
 slow.on('pageerror',e=>summary.errors.push(e.message));
 slow.on('request',request=>{
   if(new URL(request.url()).pathname.includes('/books/'))slowBooks.push(request.url());
 });
 await slow.route('**/search/*.json',async route=>{
   const slug=new URL(route.request().url()).pathname.split('/').at(-1);
   const count=(slowRequests.get(slug)||0)+1;
   slowRequests.set(slug,count);
   await new Promise(resolve=>setTimeout(resolve,1200));
   if(slug==='mesmin.json'&&count===1)await route.fulfill({status:503,body:''});
   else await route.continue();
 });
 await slow.goto(origin);
 await slow.locator('.bookcard[data-key=mesmin]').waitFor();
 await slow.evaluate(()=>{
   window.searchHeadings=[];
   const hits=document.querySelector('#hits');
   new MutationObserver(()=>{
     const heading=hits.querySelector('h3');
     if(heading)window.searchHeadings.push(heading.textContent);
   }).observe(hits,{childList:true});
 });
 const slowInput=slow.locator('#hq');
 for(const term of ['阿德萊德','玫瑰','聖梅斯曼']){
   await slowInput.fill(term);
   await slow.locator('#hits').getByText('搜尋已列入書目的傳記…').waitFor();
 }
 await slow.locator('#hits').getByText('部分傳記暫時無法搜尋，請稍後重新搜尋。').waitFor();
 const listedIndexes=catalog.books.filter(book=>book.listed).map(book=>book.slug+'.json').sort();
 assert.deepEqual([...slowRequests.keys()].sort(),listedIndexes);
 assert.ok([...slowRequests.values()].every(count=>count===1));
 assert.deepEqual(await slow.evaluate(()=>window.searchHeadings),[]);
 mark('slow search shares eight index requests across three queries and discards stale results');
 await slowInput.fill('');
 await slowInput.fill('聖梅斯曼');
 await slow.locator('#hits h3').getByText('內文搜尋結果（共 21 處）').waitFor();
 assert.deepEqual(await slow.evaluate(()=>window.searchHeadings),['內文搜尋結果（共 21 處）']);
 assert.equal(slowRequests.get('mesmin.json'),2);
 assert.ok([...slowRequests].every(([slug,count])=>count===(slug==='mesmin.json'?2:1)));
 assert.deepEqual(slowBooks,[]);
 await slow.close();
 mark('503 retries only the failed index and restores all 21 hits without fetching books');
 const isolated=await context.newPage();
 await isolated.route('**/dominic-silos/assets/reader.css',route=>route.fulfill({
   contentType:'text/css',
   body:fs.readFileSync(path.join(root,'dominic-silos/assets/reader.css'),'utf8')
     .replaceAll('env(safe-area-inset-bottom)','var(--test-safe-bottom, 0px)')
     .replace(/env\(safe-area-inset-(left|right)\)/g,'var(--test-safe-side, 0px)')
 }));
 isolated.on('pageerror',e=>summary.errors.push(e.message));
 await isolated.addInitScript(()=>localStorage.setItem('preview-marks-dominic-silos',JSON.stringify({'2hz2g2':{h:1,n:'合成奧莉亞筆記'}})));
 // The single-book entry can fetch the two dependencies while its entry script is pending.
 let resumeEntry;
 const entryGate=new Promise(resolve=>{resumeEntry=resolve});
 await isolated.route('**/dominic-silos/assets/reader.js',async route=>{await entryGate;await route.continue()},{times:1});
 const waitingForPreloads=Promise.all(['reader-offline.js','reader-search.js'].map(file=>
   isolated.waitForRequest(request=>new URL(request.url()).pathname.endsWith('/dominic-silos/assets/'+file))));
 const standalone=isolated.goto(origin+'dominic-silos/?b=dominic-silos#dominic-silos-s20');
 try{await waitingForPreloads}finally{resumeEntry()}
 await standalone;
 const oria=isolated.locator('#book-dominic-silos [data-dominic-note-key="2hz2g2"].hl.hasnote');
 await oria.waitFor();
 assert.match(await oria.textContent(),/^一位名叫奧莉亞/);
 assert.equal(await isolated.locator('.bookcard').count(),0);
 // A 200% stress case goes beyond the current 180% in-app control.
 await isolated.setViewportSize({width:320,height:568});
 await isolated.locator('#openSet').tap();
 await isolated.locator('#papers button[data-p=night]').tap();
 const night=await isolated.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor);
 await isolated.locator('#papers button[data-p=white]').tap();
 assert.notEqual(await isolated.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),night);
 await isolated.locator('#closeSet').tap();
 await isolated.evaluate(()=>document.documentElement.style.setProperty('--z','2'));
 for(const [width,height] of [[320,568],[390,844],[568,320],[320,568]]){
   await isolated.setViewportSize({width,height});
   const overflow=await isolated.evaluate(()=>{
     const w=document.documentElement.clientWidth;
     const walker=document.createTreeWalker(document.querySelector('.book'),NodeFilter.SHOW_TEXT);
     const range=document.createRange();
     let node;
     while((node=walker.nextNode())){
       if(!node.textContent.trim()||node.parentElement.closest('script,template'))continue;
       range.selectNodeContents(node);
       const clipped=[...range.getClientRects()].find(rect=>rect.width&&(rect.left<-.5||rect.right>w+.5));
       if(clipped)return {element:node.parentElement.tagName,role:node.parentElement.className,left:clipped.left,right:clipped.right,w};
     }
     return document.documentElement.scrollWidth>w?{scrollWidth:document.documentElement.scrollWidth,w}:null;
   });
   assert.equal(overflow,null,'visible book text overflows at '+width+' × '+height+' '+JSON.stringify(overflow));
 }
 await isolated.locator('#tPlay').tap();
 await isolated.locator('.book .speaking').waitFor();
 await isolated.locator('#tMore').tap();
 await isolated.setViewportSize({width:568,height:320});
 await isolated.evaluate(()=>{
   document.documentElement.style.setProperty('--test-safe-bottom','21px');
   document.documentElement.style.setProperty('--test-safe-side','44px');
   const book=document.querySelector('.book .speaking');
   book.dispatchEvent(new Event('touchmove',{bubbles:true}));
   scrollBy(0,350);
 });
 await isolated.locator('#tReturn').waitFor();
 const player=await isolated.locator('#player').evaluate(el=>{
   const rect=el.getBoundingClientRect(),css=getComputedStyle(el);
   return {top:rect.top,bottom:rect.bottom,padding:parseFloat(css.paddingBottom),left:parseFloat(css.paddingLeft)};
 });
 assert.ok(player.top>=124&&Math.abs(player.bottom-320)<1,JSON.stringify(player));
 assert.deepEqual([player.padding,player.left],[29,44]);
 const touchTarget=async id=>{
   const control=isolated.locator('#'+id);
   await control.scrollIntoViewIfNeeded();
   assert.equal(await control.evaluate(el=>{
     const r=el.getBoundingClientRect();
     return r.width>=44&&r.height>=44&&el.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2));
   }),true,id+' touch target is undersized or covered');
 };
 for(const id of ['tClose','tSlow','tFast'])await touchTarget(id);
 const resume=isolated.locator('#tReturn');
 await touchTarget('tReturn');await resume.tap();
 await resume.waitFor({state:'hidden'});
 await isolated.evaluate(()=>window.__speechBoundary(0));
 await isolated.waitForFunction(()=>{
   const element=document.querySelector('.book .speaking');
   const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
   let first;while((first=walker.nextNode())&&!first.textContent.trim()){}
   if(!first)return false;
   const start=first.textContent.search(/\S/),r=document.createRange();
   r.setStart(first,start);r.setEnd(first,start+1);
   const glyph=r.getBoundingClientRect();
   return glyph.top>=document.querySelector('#bar').getBoundingClientRect().bottom&&
     glyph.bottom<=document.querySelector('#player').getBoundingClientRect().top;
 });
 await isolated.locator('#tClose').tap();
 mark('standalone mobile at 200% keeps text, touch targets and the rotating player reading band usable');
 await isolated.close();
 mark('generated single-book preview restores an existing Dominic highlight and note');
 const panelPage=await context.newPage();
 await panelPage.setViewportSize({width:390,height:844});
 await panelPage.goto(origin+'dominic-silos/#dominic-silos-c6');
 await panelPage.locator('#book-dominic-silos:visible').waitFor();
 const active=()=>panelPage.evaluate(()=>document.activeElement.id);
 const focus=async id=>assert.equal(await active(),id);
 const keyOpen=async id=>{await panelPage.locator('#'+id).focus();await panelPage.keyboard.press('Enter')};
 const contained=async(panel,count,button='Tab')=>{
   for(let i=0;i<count;i++){
     await panelPage.keyboard.press(button);
     assert.equal(await panelPage.evaluate(id=>document.getElementById(id).contains(document.activeElement),panel),true,panel+' lost keyboard focus');
   }
 };
 await keyOpen('openNav');await focus('closeNav');
 await contained('drawer',20);await contained('drawer',20,'Shift+Tab');
 await panelPage.keyboard.press('Escape');await focus('openNav');
 await keyOpen('where');await focus('closeNav');
 await keyOpen('dRecap');await focus('rClose');
 await contained('recap',8);await contained('recap',8,'Shift+Tab');
 await panelPage.keyboard.press('Escape');
 await focus('dRecap');
 assert.equal(await panelPage.locator('#openNav').getAttribute('aria-expanded'),'true');
 await keyOpen('dRecap');await focus('rClose');
 await keyOpen('rClose');await focus('dRecap');
 await keyOpen('closeNav');await focus('where');
 await keyOpen('openSet');await focus('closeSet');
 await contained('sheet',36);await contained('sheet',36,'Shift+Tab');
 await panelPage.keyboard.press('Escape');await focus('openSet');
 await keyOpen('openSet');await keyOpen('closeSet');await focus('openSet');
 await panelPage.evaluate(()=>localStorage.setItem('preview-pos-dominic-silos','dominic-silos-c6~0|35|測試進度'));
 await panelPage.goto(origin+'dominic-silos/');
 await panelPage.locator('#tRecap:visible').waitFor();
 await keyOpen('tRecap');await focus('rClose');
 await panelPage.keyboard.press('Escape');await focus('tRecap');
 await keyOpen('openNav');await focus('closeNav');
 await panelPage.setViewportSize({width:1280,height:900});
 await panelPage.waitForFunction(()=>!document.getElementById('main').inert);
 await panelPage.locator('#dlist a:visible').last().focus();
 let leftDrawer=false;
 for(let i=0;i<4;i++){
   await panelPage.keyboard.press('Tab');
   if(await panelPage.evaluate(()=>!document.getElementById('drawer').contains(document.activeElement))){leftDrawer=true;break}
 }
 assert.equal(leftDrawer,true,'desktop sidebar must not trap Tab');
 await keyOpen('dRecap');await focus('rClose');
 await panelPage.keyboard.press('Escape');await focus('dRecap');
 await panelPage.close();
 mark('mobile panels trap keyboard focus and restore each opener; desktop sidebar remains non-modal');
 assert.equal(summary.errors.length,0,summary.errors.join('\n'));mark('no browser script errors');
}finally{
 await browser.close();await new Promise(r=>server.close(r));
 fs.writeFileSync(path.resolve(root,'..','reader-browser-'+engine+'-summary.json'),JSON.stringify(summary,null,2));
}
