import {createOffline} from './reader-offline.js';
import {createSearch,esc} from './reader-search.js';

;(async()=>{
const root=document.documentElement,$=id=>document.getElementById(id);
const offline=createOffline($('offlineNotice'));
const routeStatus=$('routeStatus'),routeMessage=$('routeMessage'),routeRetry=$('routeRetry');
const showRouteStatus=(message,retry=null)=>{
  routeStatus.hidden=!message;
  routeMessage.textContent=message;
  routeRetry.hidden=!retry;
  routeRetry.onclick=retry;
};
const validSlug=s=>typeof s==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
const loadCatalog=async()=>{
  while(true){
    showRouteStatus('載入書目…');
    try{
      const response=await fetch('./catalog.json');
      if(!response.ok)throw new Error('catalog unavailable');
      const catalog=await response.json();
      if(catalog.version!==1||!Array.isArray(catalog.books))throw new Error('catalog invalid');
      const index=new Map(),cards=document.createDocumentFragment();
      const listed=catalog.books.filter(b=>b.listed);
      for(const entry of catalog.books){
        if(!validSlug(entry.slug)||entry.fragment!=='books/'+entry.slug+'.html'||index.has(entry.slug))throw new Error('catalog entry invalid');
        index.set(entry.slug,entry);
        if(!entry.listed)continue;
        const template=document.createElement('template');
        template.innerHTML=entry.cardHtml;
        const link=template.content.firstElementChild;
        if(!link?.matches('a.bookcard')||link.dataset.key!==entry.slug)throw new Error('catalog card invalid');
        cards.append(link);
      }
      $('shelfEmpty').before(cards);
      $('shelfBookCount').textContent='共 '+listed.length+' 本，點選即可開始閱讀';
      return {bookIndex:index,listed};
    }catch{
      await new Promise(resolve=>showRouteStatus('書目暫時無法載入。',resolve));
    }
  }
};
const {bookIndex,listed}=await loadCatalog();
offline.watch(listed);
const loadingBooks=new Map(),bookSources=new WeakMap();
const ensureBook=key=>{
  if(!bookIndex.has(key))return Promise.resolve(null);
  const existing=$('book-'+key);if(existing)return Promise.resolve(existing);
  if(loadingBooks.has(key))return loadingBooks.get(key);
  const promise=(async()=>{
    const response=await fetch('./'+bookIndex.get(key).fragment);
    if(!response.ok)throw new Error(response.headers.get('X-Reader-Unavailable')||'network');
    const bytes=await response.arrayBuffer();
    const template=document.createElement('template');
    template.innerHTML=new TextDecoder().decode(bytes);
    const node=template.content.firstElementChild;
    if(!node||template.content.children.length!==1||!node.matches('main.book')||node.dataset.key!==key||node.id!=='book-'+key||!node.querySelector('.navtpl')||!node.querySelector('.recapdata'))throw new Error('book invalid');
    const recap=JSON.parse(node.querySelector('.recapdata').textContent);
    if(!recap||typeof recap!=='object'||Array.isArray(recap))throw new Error('book recap invalid');
    node.hidden=true;
    bookSources.set(node,{bytes,cached:response.headers.has('X-Reader-Offline')});
    $('main').append(node);
    return node;
  })().finally(()=>loadingBooks.delete(key));
  loadingBooks.set(key,promise);
  return promise;
};

const storageKey=k=>['marks-','listen-','pos-'].some(prefix=>k===prefix+"dominic-silos")?'preview-'+k:"dominic-reader-"+k;
const get=k=>{try{return localStorage.getItem(storageKey(k))}catch(e){return null}};
const put=(k,v)=>{try{localStorage.setItem(storageKey(k),v)}catch(e){}};
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches,glide=reduce?'instant':'smooth';
const drawer=$('drawer'),scrim=$('scrim'),sheet=$('sheet'),dlist=$('dlist');
const desktop=matchMedia('(min-width:1080px)'),wide=()=>desktop.matches;

/* state of the open book */
let book=null,readable=[],heads=[],links=new Map(),curId=null,curCh='',saveT=0,minutes=1;

/* keep the reading position across layout changes */
const anchor=()=>{for(const el of readable){const r=el.getBoundingClientRect();if(r.bottom>60)return [el,r.top]}return [null,0]};
const keep=fn=>{
  const [el,top]=anchor();
  fn();
  if(reading?.followAfterReflow())return;
  if(el)requestAnimationFrame(()=>window.scrollBy({top:el.getBoundingClientRect().top-top,behavior:'instant'}));
};

/* panels */
const expand=id=>dlist.querySelectorAll('.ch').forEach(li=>li.classList.toggle('open',li.dataset.ch===id));
const recap=$('recap');
let modal=null,blocked=[];
const focusable=el=>el&&!el.closest('[inert]')&&!el.matches(':disabled')&&el.getClientRects().length&&getComputedStyle(el).visibility==='visible';
const restoreFocus=(...choices)=>choices.find(focusable)?.focus({preventScroll:true});
const syncPanels=()=>{
  blocked.forEach(el=>el.inert=false);blocked=[];
  drawer.inert=modal?.panel!==drawer&&!(book&&wide());
  sheet.inert=modal?.panel!==sheet;
  recap.inert=modal?.panel!==recap;
  if(modal?.panel===drawer){drawer.setAttribute('role','dialog');drawer.setAttribute('aria-modal','true')}
  else {drawer.removeAttribute('role');drawer.removeAttribute('aria-modal')}
  if(modal?.panel===sheet)sheet.setAttribute('aria-modal','true');
  else sheet.removeAttribute('aria-modal');
  if(!modal)return;
  for(const el of document.body.children){
    if(el===modal.panel||el===scrim||el.inert)continue;
    el.inert=true;blocked.push(el);
  }
};
const useModal=(panel,trigger,close,parent=null)=>{
  modal={panel,trigger,close,parent};syncPanels();
  close.focus({preventScroll:true});
};
const hidePanels=(restore=true)=>{
  const current=modal;
  modal=null;
  if(recap.classList.contains('on')&&window.speechSynthesis&&window.__recapSpeaking){
    speechSynthesis.cancel();window.__recapSpeaking=false;
  }
  for(const el of [recap,drawer,sheet,scrim])el.classList.remove('on');
  $('openNav').setAttribute('aria-expanded',false);$('openSet').setAttribute('aria-expanded',false);
  syncPanels();
  if(restore&&current)restoreFocus(current.trigger,current.parent?.trigger,$('where'));
};
const closeAll=()=>hidePanels();
const prepNav=()=>{expand(curCh);const c=[...dlist.querySelectorAll('a.cur')].pop();if(c)c.scrollIntoView({block:'center',behavior:'instant'})};
const openNav=(dragged=false,trigger=$('openNav'))=>{
  if(modal?.panel===drawer)return;
  hidePanels(false);if(!dragged)prepNav();
  drawer.classList.add('on');scrim.classList.add('on');$('openNav').setAttribute('aria-expanded',true);
  useModal(drawer,trigger,$('closeNav'));
  const c=[...dlist.querySelectorAll('a.cur')].pop();if(c)c.scrollIntoView({block:'center',behavior:'instant'});
};
const openSet=(trigger=$('openSet'))=>{
  if(modal?.panel===sheet)return;
  hidePanels(false);sheet.classList.add('on');scrim.classList.add('on');$('openSet').setAttribute('aria-expanded',true);
  useModal(sheet,trigger,$('closeSet'));
};
const openRecapPanel=trigger=>{
  const parent=modal?.panel===drawer?modal:null;
  hidePanels(false);recap.classList.add('on');scrim.classList.add('on');
  useModal(recap,trigger,$('rClose'),parent);
};
const closeRecapPanel=(returnToOpener=true)=>{
  const current=modal;
  if(current?.panel!==recap)return;
  hidePanels(false);
  if(returnToOpener&&current.parent&&!wide())openNav(true,current.parent.trigger);
  if(returnToOpener&&current.trigger===$('tRecap'))showToast();
  restoreFocus(current.trigger,current.parent?.trigger,$('where'));
};
const dismissPanel=()=>modal?.panel===recap?closeRecapPanel():closeAll();
$('openNav').addEventListener('click',e=>openNav(false,e.currentTarget));
$('where').addEventListener('click',e=>{if(!book||!wide())openNav(false,e.currentTarget)});
$('closeNav').addEventListener('click',closeAll);
$('openSet').addEventListener('click',e=>sheet.classList.contains('on')?closeAll():openSet(e.currentTarget));
scrim.addEventListener('click',dismissPanel);
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){dismissPanel();return}
  if(e.key!=='Tab'||!modal)return;
  const stops=[...modal.panel.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')]
    .filter(el=>el.tabIndex>=0&&focusable(el));
  if(!stops.length)return;
  e.preventDefault();
  const at=stops.indexOf(document.activeElement);
  stops[at<0?(e.shiftKey?stops.length-1:0):(at+(e.shiftKey?-1:1)+stops.length)%stops.length].focus();
});
desktop.addEventListener('change',()=>{
  if(book&&wide()&&modal?.panel===drawer){
    const active=document.activeElement;
    hidePanels(false);
    restoreFocus(active!==$('closeNav')?active:null,$('dRecap'),$('where'));
  }else if(book&&!wide()&&!modal&&drawer.contains(document.activeElement)){
    openNav(true);
  }else syncPanels();
});
syncPanels();
const jump=id=>{let el=document.getElementById(id);if(!el)return;closeAll();setTimeout(()=>el.scrollIntoView({behavior:glide,block:'start'}),wide()?0:180)};
dlist.addEventListener('click',e=>{
  const a=e.target.closest('a[data-to]');if(!a)return;e.preventDefault();
  const li=a.parentElement;
  /* a chapter with sections only opens or closes; its sections are where you jump */
  if(a.dataset.chap&&li.classList.contains('has')){li.classList.contains('open')?li.classList.remove('open'):expand(li.dataset.ch);return}
  jump(a.dataset.to);
});
document.addEventListener('click',e=>{
  const h=e.target.closest('a[data-home]');if(h){e.preventDefault();closeAll();location.hash='';return}
  const t=e.target.closest('.toc a[data-to]');if(t){e.preventDefault();jump(t.dataset.to)}
});

/* reading settings, shared by every book */
const FONTS={
  serif:['"Noto Serif TC","PingFang TC","Microsoft JhengHei",serif','Noto+Serif+TC:wght@400;600'],
  sans:['"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif','Noto+Sans+TC:wght@400;600'],
  kai:['"LXGW WenKai TC","Kaiti TC","BiauKai","DFKai-SB",serif','LXGW+WenKai+TC:wght@400;700'],
  iansui:['"Iansui","PingFang TC","Microsoft JhengHei",serif','Iansui'],
  huninn:['"Huninn","PingFang TC","Microsoft JhengHei",sans-serif','Huninn']
};
const loaded={};
const css=gf=>loaded[gf]||(loaded[gf]=new Promise(res=>{const l=document.createElement('link');l.rel='stylesheet';l.href='https://fonts.googleapis.com/css2?family='+gf+'&display=swap';l.onload=res;l.onerror=res;document.head.appendChild(l)}));
const press=(box,attr,val)=>box.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset[attr]===String(val)));
let busy=0,curFont='serif';
const pickFont=async(f,first)=>{
  if(!FONTS[f])f='serif';curFont=f;
  const [stack,gf]=FONTS[f],my=++busy;
  press($('fonts'),'f',f);put('font',f);
  if(!first)$('fnote').textContent='字體下載中，完成後會一次切換…';
  await css(gf);
  const fam=stack.split(',')[0],text=(book||$('home')).innerText;
  try{await Promise.race([Promise.all([document.fonts.load('400 1em '+fam,text),document.fonts.load('600 1em '+fam,text)]),new Promise(r=>setTimeout(r,15000))])}catch(e){}
  if(my!==busy)return;
  $('fnote').textContent='';
  if(first)root.style.setProperty('--ff',stack);else keep(()=>root.style.setProperty('--ff',stack));
};
$('fonts').addEventListener('click',e=>{const b=e.target.closest('button[data-f]');if(b)pickFont(b.dataset.f)});
let z=parseFloat(get('zoom'))||1;
const setZ=v=>{z=Math.min(1.8,Math.max(.8,Math.round(v*10)/10));root.style.setProperty('--z',z);$('zv').textContent=Math.round(z*100)+'%';put('zoom',z)};
$('zs').addEventListener('click',()=>keep(()=>setZ(z-.1)));
$('zl').addEventListener('click',()=>keep(()=>setZ(z+.1)));
const setLh=v=>{root.style.setProperty('--lh',v);press($('lhs'),'lh',v);put('lh',v)};
$('lhs').addEventListener('click',e=>{const b=e.target.closest('button[data-lh]');if(b)keep(()=>setLh(b.dataset.lh))});
const setPaper=p=>{if(p==='auto')root.removeAttribute('data-paper');else root.setAttribute('data-paper',p);press($('papers'),'p',p);put('paper',p)};
$('papers').addEventListener('click',e=>{const b=e.target.closest('button[data-p]');if(b)setPaper(b.dataset.p)});
setZ(z);setLh(get('lh')||'1.85');setPaper(get('paper')||'auto');

/* where am I */
/* a place in the book: the id of the nearest heading above it and how many text blocks after that heading */
/* the opening words of a block, so a saved place is found again by its text even after the book is rearranged */
const snipOf=el=>(el&&el.textContent||'').replace(/[^\u3400-\u9fffA-Za-z0-9]/g,'').slice(0,24);
const findSnip=(list,sn,near)=>{if(!sn)return null;let best=-1;list.forEach((x,i)=>{if(snipOf(x)===sn&&(best<0||Math.abs(i-near)<Math.abs(best-near)))best=i});return best<0?null:list[best]};
const chOf=el=>{const h=el&&el.closest('section')?.querySelector('h2');return h?h.textContent:''};
const chName=t=>(t||'').replace(/^\s*[一二三四五六七八九十]+、/,'').trim();
const chHead=name=>{const n=chName(name);if(!n||!book)return null;return [...book.querySelectorAll('section h2')].find(h=>chName(h.textContent)===n)||null};
/* find a saved place: the same text first; if that text is gone, the start of the chapter with the same title; only then the old position */
const placeOf=(list,p,ch)=>{if(!p)return null;const [pos,sn]=p.split('^');if(sn===undefined)return null;const old=list===readable?elOf0(pos):list[+pos];
  return findSnip(list,sn,old?list.indexOf(old):0)||chHead(ch)||old||null};
const posOf=el=>{const k=readable.indexOf(el);let j=k;while(j>=0&&!readable[j].dataset.nav)j--;return (j<0?'~'+k:readable[j].dataset.nav+'~'+(k-j))+'^'+snipOf(el)};
const elOf=(p,ch)=>{if(!p)return null;return p.includes('^')?placeOf(readable,p,ch):elOf0(p)};
const elOf0=p=>{if(!p)return null;if(/^\d+$/.test(p))return readable[+p]||null;const [id,n]=p.split('~');if(!id)return readable[+n]||null;const h=book.querySelector('[data-nav="'+id+'"]');if(!h)return null;const j=readable.indexOf(h);return j<0?null:readable[Math.min(readable.length-1,j+(+n||0))]};
const posKey=()=>'pos-'+book.dataset.key;
const update=()=>{
  const y=scrollY,max=document.documentElement.scrollHeight-innerHeight;
  const pct=max>0?Math.min(1,Math.max(0,y/max)):0;

  fabs.classList.toggle('away',y<innerHeight*.6);
  if(!book){$('prog').style.width='0';return}
  {const [cs,i]=chIndex();$('chPrev').disabled=i<0;$('chNext').disabled=i>=cs.length-1}
  $('prog').style.width=(pct*100)+'%';$('dMeter').style.width=(pct*100)+'%';
  $('dStat').textContent='已讀 '+Math.round(pct*100)+'%'+(pct>=.99?'・已讀完':'・剩餘閱讀時間約 '+Math.ceil(minutes*(1-pct))+' 分鐘');
  let cur=null;for(const h of heads){if(h.getBoundingClientRect().top<130)cur=h;else break}
  const id=cur?cur.dataset.nav:'';
  if(id!==curId){
    curId=id;
    const ch=cur?cur.closest('section'):null,chH=ch?ch.querySelector('h2'):null;
    /* at a chapter heading the second line already names its first section, so the bar changes once per chapter */
    const sub=cur&&cur.tagName==='H3'?cur:(ch?ch.querySelector('h3'):null);
    $('whereCh').textContent=chH?chH.textContent:book.dataset.name;
    $('whereSub').textContent=sub?sub.textContent:(chH?book.dataset.name:'聖人傳記系列');
    links.forEach(a=>a.classList.remove('cur'));
    const nc=ch?ch.id:'';
    if(nc!==curCh){curCh=nc;if(wide()||!drawer.classList.contains('on'))expand(curCh)}
    if(ch&&links.get(ch.id))links.get(ch.id).classList.add('cur');
    if(sub&&links.get(sub.id))links.get(sub.id).classList.add('cur');
    let past=!!ch;dlist.querySelectorAll('.ch>a').forEach(a=>{if(ch&&a.dataset.to===ch.id)past=false;a.classList.toggle('done',past)});
  }
  clearTimeout(saveT);const b=book;saveT=setTimeout(()=>{if(b!==book||reading?.playing())return;const [el]=anchor();if(el&&pct>.02&&Date.now()-(window.__openAt||0)>2000)put(posKey(),posOf(el)+'|'+Math.round(pct*100)+'|'+$('whereCh').textContent)},400);
};
let tick=false;addEventListener('scroll',()=>{if(!tick){tick=true;requestAnimationFrame(()=>{tick=false;update()})}},{passive:true});
addEventListener('resize',update);
/* the button column stays invisible so it never covers the text; a first tap reveals it,
   taps while it is showing act, and it fades again three seconds after the last tap */
const fabs=$('fabs');let fabT=0;
const showFabs=()=>{fabs.classList.add('show');clearTimeout(fabT);fabT=setTimeout(()=>fabs.classList.remove('show'),3000)};
fabs.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!fabs.classList.contains('show')){e.stopPropagation();showFabs();return}
  showFabs();
  if(!b||b.disabled)return;
  if(b.id==='toTop')scrollTo({top:0,behavior:glide});
},true);
fabs.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible'))showFabs()});
/* previous / next chapter */
const chapters=()=>book?[...book.querySelectorAll('section[id] > h2')]:[];
const chIndex=()=>{const cs=chapters();let i=-1;cs.forEach((h,k)=>{if(h.getBoundingClientRect().top<130)i=k});return [cs,i]};
$('chPrev').addEventListener('click',e=>{if(!fabs.classList.contains('show'))return;const [cs,i]=chIndex();if(i>0)cs[i-1].scrollIntoView({behavior:glide,block:'start'});else if(i===0)scrollTo({top:0,behavior:glide})});
$('chNext').addEventListener('click',e=>{if(!fabs.classList.contains('show'))return;const [cs,i]=chIndex();if(i+1<cs.length)cs[i+1].scrollIntoView({behavior:glide,block:'start'})});

/* shelf progress */
const shelf=()=>document.querySelectorAll('.bookcard').forEach(c=>{const s=(get('pos-'+c.dataset.key)||'').split('|');c.querySelector('.bprog').textContent=s.length===3?'・已讀 '+s[1]+'%':''});

/* A book or chapter hash can be opened directly. A bare ?b= link keeps the single-book view. */
const routeTarget=()=>{
  const requested="dominic-silos";
  const hash=location.hash.slice(1);
  if(bookIndex.has(hash))return {key:hash,anchor:'',solo:requested===hash};
  const chapter=hash.match(/^(.+)-[cs]\d+$/);
  if(chapter&&bookIndex.has(chapter[1]))return {key:chapter[1],anchor:hash,solo:requested===chapter[1]};
  if(bookIndex.has(requested)){
    const url=new URL(location.href);
    url.hash=requested;
    history.replaceState(history.state,'',url);
    return {key:requested,anchor:'',solo:true};
  }
  return {key:null,anchor:'',solo:false};
};
const toast=$('toast');let toastT=0;
const showToast=()=>{toast.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>toast.classList.remove('on'),20000);};
let reading=null,readingLoad=null;
const loadReading=()=>readingLoad??=(Promise.all([
  import('./reader-book.js'),import('./reader-speech.js'),import('../tts-pronunciation.js').catch(()=>{})
]).then(([{createBookReader}])=>reading=createBookReader({$,root,glide,closeAll,esc,get,put,placeOf,posKey,posOf,snipOf,chOf,anchor,getBook:()=>book,getReadable:()=>readable,toast,showToast,openRecapPanel,closeRecapPanel})).catch(error=>{readingLoad=null;throw error}));
let routeGeneration=0;
const route=async()=>{
  const generation=++routeGeneration;
  closeAll();toast.classList.remove('on');offline.clear();
  search.closeFind();reading?.close();
  document.getElementById('player').classList.remove('on','open');document.body.classList.remove('barshown');
  const {key,anchor,solo}=routeTarget();
  let next=null,unavailable=null;
  if(key){
    showRouteStatus('載入 '+bookIndex.get(key).name+'…');
    try{[next]=await Promise.all([ensureBook(key),loadReading()])}catch(error){unavailable=error.message||'network'}
    if(generation!==routeGeneration)return;
  }
  const offlineMiss=unavailable&&(!navigator.onLine||unavailable==='offline');
  const errorMessage=offlineMiss?'這本傳記尚未儲存供離線閱讀。請在連線後重試。':
    unavailable==='release'?'這本傳記已有新版。請關閉本站分頁後重新開啟。':
      unavailable?'這本傳記暫時無法載入。':'';
  showRouteStatus(errorMessage,unavailable?route:null);
  document.body.classList.toggle('solo',solo&&!!next);

  document.querySelectorAll('.book').forEach(a=>a.hidden=a!==next);
  $('home').hidden=!!next;$('homeMain').hidden=!!next;
  book=next;curId=null;curCh='';if(window.__fillVoices)window.__fillVoices();
  document.body.classList.toggle('reading',!!book);document.body.classList.toggle('home',!book);
  syncPanels();
  if(book){
    reading.prepareBook(book);reading.showBar();
    const source=bookSources.get(book);
    if(source)offline.save(bookIndex.get(key).fragment,source.bytes,source.cached);
  }
  if(book){
    dlist.innerHTML=book.querySelector('.navtpl').innerHTML;
    $('dbooks').innerHTML=book.querySelector('.booknav').innerHTML.replace(/‹ 上一位聖人/g,'<svg class="cv" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4l-8 8 8 8"/></svg><span>上一位</span>').replace(/下一位聖人 ›/g,'<svg class="cv" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4l8 8-8 8"/></svg><span>下一位</span>');
    $('dTitle').textContent='目錄';
    links=new Map([...dlist.querySelectorAll('a[data-to]')].map(a=>[a.dataset.to,a]));
    readable=[...book.querySelectorAll('.wrap p,.wrap h2,.wrap h3,.wrap h4,.wrap li,.wrap dt,.wrap dd,.wrap blockquote,.wrap .card')];
    heads=[...book.querySelectorAll('[data-nav]')];
    window.__openAt=Date.now();minutes=+book.dataset.min;$('dName').textContent=book.dataset.name;
    document.title=book.dataset.name+'｜聖人傳記';
  }else{
    dlist.innerHTML=[...document.querySelectorAll('.bookcard')].map(c=>{
      const s=(get('pos-'+c.dataset.key)||'').split('|');
      const sm=c.querySelectorAll('.btext small');
      return '<li class="ch shelfnav"><a href="#'+c.dataset.key+'"><span class="bi">'+c.querySelector('.bicon').innerHTML+'</span><span class="bt"><b>'+c.querySelector('.btext b').textContent+'</b><i>'+c.querySelector('.btext i').textContent+'</i><small>'+sm[1].firstChild.textContent+(s.length===3?'・已讀 '+s[1]+'%':'')+'</small></span></a></li>'}).join('');
    links=new Map();$('dTitle').textContent='書目';$('dName').textContent='聖人傳記';$('dStat').textContent='共 '+document.querySelectorAll('.bookcard').length+' 本，點選即可開始閱讀';
    readable=[];heads=[];$('whereCh').textContent='聖人傳記';$('whereSub').textContent='聖人傳記系列';document.title='聖人傳記';shelf();
  }
  scrollTo({top:0,behavior:'instant'});
  pickFont(get('font')||'serif',true);
  update();
  if(book&&!search.openPending()){
    const destination=anchor&&$(anchor);
    if(destination&&book.contains(destination)){
      destination.scrollIntoView({block:'start',behavior:'instant'});
      update();
      return;
    }
    const s=(get(posKey())||'').split('|'),el=s.length===3?elOf(s[0],s[2]):null;
    if(el){
      $('toastT').textContent='上次讀到「'+(chOf(el)||s[2])+'」（'+s[1]+'%）';$('tGo').textContent='繼續閱讀';$('tNo').textContent='從頭讀';$('tRecap').hidden=false;
      showToast();
      $('tGo').onclick=()=>{toast.classList.remove('on');window.__jumpTo=el;el.scrollIntoView({block:'start',behavior:glide})};
      $('tNo').onclick=()=>{toast.classList.remove('on');put(posKey(),'')};
      $('tRecap').onclick=()=>{toast.classList.remove('on');reading.openRecap(el,true,$('tRecap'))};
      $('tX').onclick=()=>toast.classList.remove('on');
    }
  }
};
$('closeSet').addEventListener('click',closeAll);

/* swipes that follow the finger: a rightward swipe anywhere on the screen pulls out the
   contents, a leftward swipe anywhere pulls out the settings; dragging an open panel back
   toward its side closes it. The outermost strip of the screen belongs to the phone's own back gesture. */
let g=null;
const SYS=16;
const panelOf=m=>m==='openNav'||m==='closeNav'?drawer:sheet;
const setDrag=(m,p)=>{
  const el=panelOf(m);p=Math.min(1,Math.max(0,p));g.p=p;
  el.style.transition='none';el.style.visibility='visible';scrim.style.transition='none';
  el.style.transform=el===drawer?'translateX('+((p-1)*102)+'%)':'translateX('+((1-p)*102)+'%)';
  scrim.style.opacity=p;scrim.style.pointerEvents='none';
};
const endDrag=open=>{
  const el=panelOf(g.mode);
  el.style.transition='';el.style.transform='';el.style.visibility='';scrim.style.transition='';scrim.style.opacity='';scrim.style.pointerEvents='';
  if(open){if(el===drawer)openNav(true);else openSet()}else closeAll();
};
addEventListener('touchstart',e=>{
  g=null;
  if(e.touches.length!==1)return;
  const t=e.touches[0],x=t.clientX,W=innerWidth;
  let mode='';
  if(e.target.closest('.recap,.player,.findbar,input,select,textarea')||document.getElementById('recap').classList.contains('on'))return;
  if(modal?.panel===drawer)mode='closeNav';
  else if(sheet.classList.contains('on'))mode='closeSet';
  else mode='open';  /* direction decides: rightward = contents, leftward = settings, from anywhere */
  if(!mode)return;
  if(x<SYS&&!e.target.closest('a,button'))e.preventDefault();
  g={mode,x0:x,y0:t.clientY,t0:Date.now(),lock:0,p:mode.startsWith('close')?1:0,w:mode==='open'?300:(panelOf(mode).offsetWidth||300)};
},{passive:false});
addEventListener('touchmove',e=>{
  if(!g)return;
  const t=e.touches[0],dx=t.clientX-g.x0,dy=t.clientY-g.y0;
  if(!g.lock){
    if(Math.abs(dx)<10&&Math.abs(dy)<10)return;
    if(g.mode==='open'){if(dx>0&&(!book||!wide()))g.mode='openNav';else if(dx<0)g.mode='openSet';else{g=null;return}g.w=panelOf(g.mode).offsetWidth||300}
    const dirOk=g.mode==='openNav'||g.mode==='closeSet'?dx>0:dx<0;
    if(Math.abs(dx)>Math.abs(dy)*1.2&&dirOk){g.lock=1;if(g.mode==='openNav')prepNav()}
    else{g=null;return}
  }
  e.preventDefault();
  const d=Math.abs(dx)/g.w;
  setDrag(g.mode,g.mode.startsWith('open')?d:1-d);
},{passive:false});
const finish=e=>{
  if(!g)return;
  if(!g.lock){g=null;return}
  const t=e.changedTouches[0],dx=t.clientX-g.x0,v=Math.abs(dx)/Math.max(1,Date.now()-g.t0);
  const opening=g.mode.startsWith('open');
  const open=opening?(g.p>.35||v>.5):!(1-g.p>.35||v>.5);
  endDrag(open);g=null;
};
addEventListener('touchend',finish,{passive:true});
addEventListener('touchcancel',finish,{passive:true});

{const b=$('advSw'),set=v=>{document.body.classList.toggle('advon',v);b.setAttribute('aria-checked',v)};set(get('adv')==='1');b.addEventListener('click',()=>{const v=b.getAttribute('aria-checked')!=='true';set(v);put('adv',v?'1':'0')})}
const search=createSearch({$,root,glide,closeAll,ensureBook,getBook:()=>book});
addEventListener('hashchange',route);
route();
})().catch(error=>{
  console.error('Saint reader initialization failed:',error);
  const el=document.getElementById('routeStatus');
  if(el){
    el.hidden=false;
    document.getElementById('routeMessage').textContent='閱讀器暫時無法啟動。';
    const retry=document.getElementById('routeRetry');
    retry.hidden=false;
    retry.onclick=()=>location.reload();
  }
});
