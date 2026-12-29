
;(async()=>{
const root=document.documentElement,$=id=>document.getElementById(id);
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
const loadingBooks=new Map();
const ensureBook=key=>{
  if(!bookIndex.has(key))return Promise.resolve(null);
  const existing=$('book-'+key);if(existing)return Promise.resolve(existing);
  if(loadingBooks.has(key))return loadingBooks.get(key);
  const promise=(async()=>{
    const response=await fetch('./'+bookIndex.get(key).fragment);
    if(!response.ok)throw new Error('book unavailable');
    const template=document.createElement('template');
    template.innerHTML=await response.text();
    const node=template.content.firstElementChild;
    if(!node||template.content.children.length!==1||!node.matches('main.book')||node.dataset.key!==key||node.id!=='book-'+key||!node.querySelector('.navtpl')||!node.querySelector('.recapdata'))throw new Error('book invalid');
    const recap=JSON.parse(node.querySelector('.recapdata').textContent);
    if(!recap||typeof recap!=='object'||Array.isArray(recap))throw new Error('book recap invalid');
    node.hidden=true;
    prepareBook(node);
    $('main').append(node);
    return node;
  })().finally(()=>loadingBooks.delete(key));
  loadingBooks.set(key,promise);
  return promise;
};

const get=k=>{try{return localStorage.getItem('preview-'+k)}catch(e){return null}};
const put=(k,v)=>{try{localStorage.setItem('preview-'+k,v)}catch(e){}};
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches,glide=reduce?'instant':'smooth';
const drawer=$('drawer'),scrim=$('scrim'),sheet=$('sheet'),dlist=$('dlist');
const wide=()=>matchMedia('(min-width:1080px)').matches;

/* state of the open book */
let book=null,readable=[],heads=[],links=new Map(),curId=null,curCh='',saveT=0,minutes=1;

/* keep the reading position across layout changes */
const anchor=()=>{for(const el of readable){const r=el.getBoundingClientRect();if(r.bottom>60)return [el,r.top]}return [null,0]};
const keep=fn=>{const [el,top]=anchor();fn();if(el)requestAnimationFrame(()=>window.scrollBy({top:el.getBoundingClientRect().top-top,behavior:'instant'}))};

/* panels */
const expand=id=>dlist.querySelectorAll('.ch').forEach(li=>li.classList.toggle('open',li.dataset.ch===id));
const closeAll=()=>{const rc=document.getElementById('recap');if(rc&&rc.classList.contains('on')){rc.classList.remove('on');if(window.speechSynthesis&&window.__recapSpeaking){speechSynthesis.cancel();window.__recapSpeaking=false}}if(!wide())drawer.classList.remove('on');sheet.classList.remove('on');scrim.classList.remove('on');$('openNav').setAttribute('aria-expanded',false);$('openSet').setAttribute('aria-expanded',false)};
const prepNav=()=>{expand(curCh);const c=[...dlist.querySelectorAll('a.cur')].pop();if(c)c.scrollIntoView({block:'center',behavior:'instant'})};
const openNav=(dragged)=>{closeAll();if(dragged!==true)prepNav();drawer.classList.add('on');scrim.classList.add('on');$('openNav').setAttribute('aria-expanded',true);const c=[...dlist.querySelectorAll('a.cur')].pop();if(c)c.scrollIntoView({block:'center',behavior:'instant'})};
const openSet=()=>{closeAll();sheet.classList.add('on');scrim.classList.add('on');$('openSet').setAttribute('aria-expanded',true)};
$('openNav').addEventListener('click',()=>openNav());
$('where').addEventListener('click',()=>{if(!book||!wide())openNav()});
$('closeNav').addEventListener('click',closeAll);
$('openSet').addEventListener('click',()=>sheet.classList.contains('on')?closeAll():openSet());
scrim.addEventListener('click',closeAll);
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeAll()});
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
  clearTimeout(saveT);const b=book;saveT=setTimeout(()=>{if(b!==book||tts.playing)return;const [el]=anchor();if(el&&pct>.02&&Date.now()-(window.__openAt||0)>2000)put(posKey(),posOf(el)+'|'+Math.round(pct*100)+'|'+$('whereCh').textContent)},400);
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
  const requested=new URLSearchParams(location.search).get('b');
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
let routeGeneration=0;
const route=async()=>{
  const generation=++routeGeneration;
  closeAll();toast.classList.remove('on');
  if(typeof closeFind==='function'){closeFind();if(tts.on)closePlayer()}
  document.getElementById('player').classList.remove('on','open');document.body.classList.remove('barshown');
  const {key,anchor,solo}=routeTarget();
  let next=null,unavailable=false;
  if(key){
    showRouteStatus('載入 '+bookIndex.get(key).name+'…');
    try{next=await ensureBook(key)}catch{unavailable=true}
    if(generation!==routeGeneration)return;
  }
  showRouteStatus(unavailable?'這本傳記暫時無法載入。':'',unavailable?route:null);
  document.body.classList.toggle('solo',solo&&!!next);

  document.querySelectorAll('.book').forEach(a=>a.hidden=a!==next);
  $('home').hidden=!!next;$('homeMain').hidden=!!next;
  book=next;curId=null;curCh='';if(window.__fillVoices)window.__fillVoices();
  document.body.classList.toggle('reading',!!book);document.body.classList.toggle('home',!book);
  if(book)setTimeout(()=>{if(typeof showBar==='function')showBar()},0);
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
  if(book&&pendingHit&&pendingHit.key===book.dataset.key){
    const ph=pendingHit;pendingHit=null;
    const el=[...book.querySelectorAll(BLOCKS)][ph.ix];
    setTimeout(()=>openFind(ph.term,el),50);
  }else if(book){
    const destination=anchor&&$(anchor);
    if(destination&&book.contains(destination)){
      destination.scrollIntoView({block:'start',behavior:'instant'});
      update();
      return;
    }
    const s=(get(posKey())||'').split('|'),el=s.length===3?elOf(s[0],s[2]):null;
    if(el){
      $('toastT').textContent='上次讀到「'+(chOf(el)||s[2])+'」（'+s[1]+'%）';$('tGo').textContent='繼續閱讀';$('tNo').textContent='從頭讀';$('tRecap').hidden=false;
      toast.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>toast.classList.remove('on'),20000);
      $('tGo').onclick=()=>{toast.classList.remove('on');window.__jumpTo=el;el.scrollIntoView({block:'start',behavior:glide})};
      $('tNo').onclick=()=>{toast.classList.remove('on');put(posKey(),'')};
      $('tRecap').onclick=()=>{toast.classList.remove('on');openRecap(el,true)};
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
  if(drawer.classList.contains('on')&&!wide())mode='closeNav';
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

/* ================= search inside a book ================= */
const findbar=$('findbar'),fq=$('fq');
let marks=[],mi=-1,fT=0;
const SKIP='.toc,.booknav,.end,.cover,script,style,template';
const norm=t=>t.toLowerCase();
const clearMarks=()=>{const ps=new Set();marks.forEach(m=>{const p=m.parentNode;if(!p)return;p.replaceChild(document.createTextNode(m.textContent),m);ps.add(p)});ps.forEach(p=>p.normalize());marks=[];mi=-1};
const markIn=(root,term)=>{
  const out=[];if(!term)return out;const t=norm(term);
  const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement.closest(SKIP)||!n.nodeValue.trim()?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});
  const nodes=[];while(w.nextNode())nodes.push(w.currentNode);
  for(const n of nodes){
    const v=n.nodeValue,lv=norm(v);let i=lv.indexOf(t);if(i<0)continue;
    const frag=document.createDocumentFragment();let last=0;
    while(i>=0){frag.append(v.slice(last,i));const m=document.createElement('mark');m.textContent=v.slice(i,i+t.length);frag.append(m);out.push(m);last=i+t.length;i=lv.indexOf(t,last)}
    frag.append(v.slice(last));n.parentNode.replaceChild(frag,n);
  }
  return out;
};
const showHit=(k,smooth=true)=>{
  if(!marks.length){$('fcount').textContent=fq.value.trim()?'0 筆':'';return}
  mi=(k+marks.length)%marks.length;
  marks.forEach(m=>m.classList.remove('now'));const m=marks[mi];m.classList.add('now');
  $('fcount').textContent=(mi+1)+' / '+marks.length;
  const r=m.getBoundingClientRect(),top=scrollY+r.top-Math.max(140,innerHeight*.35);
  scrollTo({top,behavior:smooth?glide:'instant'});
};
const runFind=(term,startEl)=>{
  clearMarks();if(!book)return;
  marks=markIn(book.querySelector('.wrap'),term.trim());
  if(!marks.length){$('fcount').textContent=term.trim()?'0 筆':'';return}
  let k=0;
  if(startEl){const j=marks.findIndex(m=>startEl.contains(m));if(j>=0)k=j}
  else{const j=marks.findIndex(m=>m.getBoundingClientRect().top>110);if(j>=0)k=j}
  showHit(k,!startEl);
};
const openFind=(term,startEl)=>{
  closeAll();
  if(!book){$('hq').focus();$('home').querySelector('.hsearch').scrollIntoView({behavior:glide,block:'center'});return}
  findbar.classList.add('on');root.classList.add('finding');$('openFind').setAttribute('aria-expanded',true);
  if(term!==undefined){fq.value=term;runFind(term,startEl)}
  else fq.focus();
};
const closeFind=()=>{findbar.classList.remove('on');root.classList.remove('finding');$('openFind').setAttribute('aria-expanded',false);clearMarks();fq.value='';$('fcount').textContent='';fq.blur()};
$('openFind').addEventListener('click',()=>findbar.classList.contains('on')?closeFind():openFind());
$('fClose').addEventListener('click',closeFind);
fq.addEventListener('input',()=>{clearTimeout(fT);fT=setTimeout(()=>runFind(fq.value),250)});
fq.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();if(marks.length)showHit(mi+(e.shiftKey?-1:1));fq.blur()}else if(e.key==='Escape')closeFind()});
$('fPrev').addEventListener('click',()=>showHit(mi-1));
$('fNext').addEventListener('click',()=>showHit(mi+1));

/* ================= search and filters on the shelf ================= */
const hq=$('hq'),cards=[...document.querySelectorAll('.bookcard')];
const picked=new Map();
const chips=[...document.querySelectorAll('.fchip')];
$('fToggle').addEventListener('click',()=>{const p=$('fpanel'),open=p.hidden;p.hidden=!open;$('fToggle').setAttribute('aria-expanded',open)});
chips.forEach(c=>c.addEventListener('click',()=>{c.setAttribute('aria-pressed',c.getAttribute('aria-pressed')!=='true');shelfFilter()}));
$('fReset').addEventListener('click',()=>{chips.forEach(c=>c.setAttribute('aria-pressed','false'));shelfFilter()});
$('hqClear').addEventListener('click',()=>{hq.value='';shelfFilter();hq.focus()});
let hT=0;hq.addEventListener('input',()=>{
  clearTimeout(hT);shelfGeneration++;
  // Invalidate pending responses immediately, not after the debounce delay.
  const hits=$('hits');hits.hidden=true;hits.replaceChildren();
  $('hqClear').hidden=!hq.value.trim();
  hT=setTimeout(shelfFilter,200);
});
hq.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();hq.blur()}});
const esc=t=>t.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const snippet=(text,i,len)=>{const a=Math.max(0,i-22),b=Math.min(text.length,i+len+40);return (a>0?'…':'')+esc(text.slice(a,i))+'<mark>'+esc(text.slice(i,i+len))+'</mark>'+esc(text.slice(i+len,b))+(b<text.length?'…':'')};
const BLOCKS='.wrap p,.wrap li,.wrap h2,.wrap h3,.wrap h4,.wrap dt,.wrap dd,.wrap blockquote,.wrap .card';
let pendingHit=null;
let shelfGeneration=0;
const shelfFilter=async()=>{
  const generation=++shelfGeneration;
  const term=hq.value.trim(),t=norm(term);
  $('hqClear').hidden=!term;
  const sel={};chips.forEach(c=>{if(c.getAttribute('aria-pressed')==='true')(sel[c.dataset.g]=sel[c.dataset.g]||[]).push(c.dataset.t)});
  const groups=Object.values(sel),n=groups.reduce((a,g)=>a+g.length,0);
  $('fCount').textContent=n?'（'+n+'）':'';
  const hitsBox=$('hits');let html='',shown=0,textHits=0,incomplete=false;
  if(t){
    // Global text search is opt-in; opening the shelf or a book never downloads other books.
    hitsBox.hidden=false;hitsBox.textContent='搜尋已列入書目的傳記…';
    const results=await Promise.allSettled(cards.filter(c=>groups.every(g=>g.some(x=>c.dataset.tags.split('|').includes(x)))).map(c=>ensureBook(c.dataset.key)));
    if(generation!==shelfGeneration)return;
    incomplete=results.some(r=>r.status==='rejected');
  }
  cards.forEach(c=>{
    const tags=c.dataset.tags.split('|');
    const okTags=groups.every(g=>g.some(x=>tags.includes(x)));
    if(!okTags){c.hidden=true;return}
    const art=document.getElementById('book-'+c.dataset.key);
    let okText=!t,list=[];
    if(t){
      if(norm(c.dataset.meta).includes(t))okText=true;
      [...(art?.querySelectorAll(BLOCKS)||[])].forEach((el,ix)=>{if(el.closest('.toc,.booknav,.end')||(el.closest('.card')&&!el.classList.contains('card')))return;const tx=el.textContent,i=norm(tx).indexOf(t);if(i>=0)list.push([ix,tx,i,el.closest('section')?.querySelector('h2')?.textContent||''])});
      if(list.length)okText=true;
    }
    const ok=okText;c.hidden=!ok;if(ok)shown++;
    if(ok&&t&&list.length){
      textHits+=list.length;
      html+='<div class="hitbook"><b>'+esc(art.dataset.name)+'<small>內文 '+list.length+' 處</small></b>'+list.slice(0,5).map(([ix,tx,i,ch])=>'<button class="hit" data-k="'+c.dataset.key+'" data-ix="'+ix+'"><small>'+esc(ch)+'</small>'+snippet(tx,i,term.length)+'</button>').join('')+(list.length>5?'<span class="more">還有 '+(list.length-5)+' 處，打開這本書後可用上方的搜尋逐筆查看</span>':'')+'</div>';
    }
  });
  $('shelfEmpty').hidden=shown>0;
  $('shelfTitle').textContent=t||n?'書目（'+shown+' 本）':'書目';
  hitsBox.hidden=!html&&!incomplete;hitsBox.innerHTML=(html?'<h3>內文搜尋結果（共 '+textHits+' 處）</h3>'+html:'')+(incomplete?'<p>部分傳記暫時無法搜尋，請稍後重新搜尋。</p>':'');
};
$('hits').addEventListener('click',e=>{const b=e.target.closest('.hit');if(!b||$('hits').hidden)return;pendingHit={key:b.dataset.k,ix:+b.dataset.ix,term:hq.value.trim()};location.hash=b.dataset.k});

/* ================= voice reading ================= */
const synth=window.speechSynthesis;
const player=$('player');
const tts={on:false,playing:false,items:[],i:0,parts:[],pi:0,voice:null,rate:(+get('tts-rate')>=0.5&&+get('tts-rate')<=2?+get('tts-rate'):1.1),pitch:+(get('tts-pitch')||1),
  follow:get('tts-follow')!=='0',heads:false,skipRefs:get('tts-skiprefs')!=='0',sleepAt:0,sleepCh:false,startCh:null,gen:0,keep:null};
/* List the browser’s Chinese voices with Taiwanese Mandarin first. */
const voicesZh=()=>synth?synth.getVoices().filter(v=>/^(zh|cmn|yue)([-_]|$)/i.test(v.lang)):[];
const fillVoices=()=>{
  const sel=$('tVoice');let vs=voicesZh();
  const raw=v=>/^[a-z]{2,3}[-_]/i.test(v.name);
  const region=v=>{
    const l=(v.lang||'').replace(/_/g,'-').toLowerCase();
    if(/^yue/.test(l))return '粵語（香港）';
    if(/-tw$/.test(l))return '台灣';
    if(/-cn$/.test(l))return '中國大陸';
    if(/-hk$/.test(l))return '香港';
    if(/-sg$/.test(l))return '新加坡';
    if(/-mo$/.test(l))return '澳門';
    return v.lang||'中文';
  };
  const regionRank=v=>/TW/i.test(v.lang)?0:/CN/i.test(v.lang)?1:/HK|yue/i.test(v.lang)?2:/SG/i.test(v.lang)?3:4;
  const qualityRank=v=>(/enhanced|premium|加強|高品質|neural|natural/i.test(v.name)?0:1)+(raw(v)?2:0)+(v.localService===false?.5:0);
  vs.sort((a,b)=>regionRank(a)-regionRank(b)||qualityRank(a)-qualityRank(b)||a.name.localeCompare(b.name));
  const seen=new Set();
  vs=vs.filter(v=>{const key=v.voiceURI||JSON.stringify([v.name,v.lang,v.localService]);if(seen.has(key))return false;seen.add(key);return true});
  const counts={};const lab=v=>{
    const r=region(v);
    if(raw(v)){counts[r]=(counts[r]||0)+1;return r+'語音 '+counts[r]}
    const name=v.name.replace(/\s*[\(（][^)）]*(Taiwan|台灣|臺灣|Chinese|中文)[^)）]*[\)）]\s*/gi,' ').replace(/^(Microsoft|Google)\s*/i,'').trim();
    return name+'（'+r+'）';
  };
  sel.innerHTML=(vs.length?vs.map((v,k)=>'<option value="'+k+'">'+esc(lab(v))+'</option>').join(''):'<option>這台手機沒有中文聲音</option>');
  const saved=get('tts-voice');let k=vs.findIndex(v=>v.voiceURI===saved);if(k<0)k=Math.max(0,vs.findIndex(v=>v.name===saved));
  tts.voice=vs[k]||null;sel._vs=vs;sel._k=k;
  sel.value=String(k);
  $('tVoiceNote').textContent='顯示此瀏覽器提供的所有中文語音；實際可用項目依手機與瀏覽器而異。';
};
window.__fillVoices=fillVoices;
fillVoices();
if(synth){synth.addEventListener?.('voiceschanged',fillVoices);if('onvoiceschanged' in synth)synth.onvoiceschanged=fillVoices}
$('tTry').addEventListener('click',()=>{if(!synth)return;unlock();if(tts.playing)pause();synth.cancel();setTimeout(()=>{const u=new SpeechSynthesisUtterance('您好，這是聖人傳記的語音導讀，現在試聽這個聲音。');u.lang=tts.voice?tts.voice.lang:'zh-TW';if(tts.voice)u.voice=tts.voice;u.rate=tts.rate;u.pitch=tts.pitch;window.__tryU=u;synth.speak(u)},150)});
$('tVoice').addEventListener('change',e=>{const el=e.target;
  const v=el._vs&&el._vs[+el.value];if(!v)return;
  tts.voice=v;el._k=+el.value;put('tts-voice',v.voiceURI||v.name);
  if(tts.playing)resumePart()});
const segPick=(box,attr,val)=>box.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset[attr]===String(val)));
const rates=[0.8,0.9,1,1.1,1.2,1.3,1.4,1.5];
const fmtR=r=>r.toFixed(2).replace(/0$/,'')+'×';
const showRate=r=>{const R=$('tRateR');R.value=r;R.style.setProperty('--fill',((r-0.5)/1.5*100)+'%');$('tRateV').textContent=r.toFixed(2)+'×';$('tRate').textContent=fmtR(r)};
const setRate=r=>{r=Math.round(Math.min(2,Math.max(0.5,r))*100)/100;put('tts-rate',r);if(tts.playing)liveRate(r);else{tts.rate=r;showRate(r)}};
const setPitch=p=>{tts.pitch=p;put('tts-pitch',p);segPick($('tPitches'),'p',p);if(tts.playing)resumePart()};
$('tRateR').addEventListener('input',e=>{const r=+e.target.value;if(tts.playing)liveRate(r);else showRate(r)});
$('tRateR').addEventListener('change',e=>setRate(+e.target.value));
$('tSlow').addEventListener('click',()=>setRate(tts.rate-0.05));
$('tFast').addEventListener('click',()=>setRate(tts.rate+0.05));
$('tRate').addEventListener('click',()=>setRate(rates.find(x=>x>tts.rate+0.001)||rates[0]));
$('tPitches').addEventListener('click',e=>{const b=e.target.closest('button[data-p]');if(b)setPitch(+b.dataset.p)});
const sw=(id,key,prop)=>{const b=$(id);b.setAttribute('aria-checked',tts[prop]);b.addEventListener('click',()=>{tts[prop]=!tts[prop];b.setAttribute('aria-checked',tts[prop]);put(key,tts[prop]?'1':'0');if(prop!=='follow'&&tts.on)buildItems(true)})};
sw('tFollow','tts-follow','follow');sw('tSkipRefs','tts-skiprefs','skipRefs');
setRate(tts.rate);setPitch(tts.pitch);segPick($('tSleep'),'s','0');
$('tSleep').addEventListener('click',e=>{const b=e.target.closest('button[data-s]');if(!b)return;segPick($('tSleep'),'s',b.dataset.s);
  tts.sleepCh=b.dataset.s==='ch';tts.sleepAt=(!tts.sleepCh&&+b.dataset.s)?Date.now()+b.dataset.s*60000:0;tts.startCh=tts.sleepCh?curItemCh():null;status()});

/* Shared/book-specific pronunciation rules live in tts-pronunciation.js. If loading fails, ordinary speech still works. */
/* how text is spoken: numbers, years, scripture references, symbols and foreign words are turned into words the voice reads naturally (the page itself is unchanged) */
/* A Chinese name followed by a Latin-script gloss is read with its gloss. */
const NAME_GLOSS = String.raw`([\p{Script=Han}]{2,12})[（(]([\p{Script=Latin}][\p{Script=Latin}\p{M} .’'\-]{0,60})[)）]`;
const sayFix=(()=>{
  const HAN=/[\u3400-\u9fff]/,D='零一二三四五六七八九';
  const FL='A-Za-z\\u00C0-\\u024F\\u0300-\\u036F\\u0370-\\u03FF\\u1E00-\\u1FFF\\u0590-\\u05FF';
  const reF=new RegExp('['+FL+'][\\s'+FL+'\'’.\\-:&]*['+FL+'.]','g'),hasF=new RegExp('['+FL+']{2}');
  const noF=s=>s.replace(reF,m=>m.replace(/[.\s]/g,'').length>=2?' ':m);
  const cn4=n=>{if(n<10)return D[n];if(n<20)return '十'+(n%10?D[n%10]:'');const u=['千','百','十',''];let s='',z=false,st=false;
    String(n).padStart(4,'0').split('').forEach((c,i)=>{const d=+c;if(!d){if(st)z=true;return}if(z){s+='零';z=false}s+=D[d]+u[i];st=true});return s};
  const cn=n=>n<1e4?cn4(n):cn4(Math.floor(n/1e4))+'萬'+(n%1e4?(n%1e4<1000?'零':'')+cn4(n%1e4):'');
  const yr=s=>s.split('').map(c=>D[+c]).join(''),yearNum=s=>cn(+s); /* 小數逐位讀；年份按數量讀法 */
  const BK={'瑪':'瑪竇福音','谷':'馬爾谷福音','路':'路加福音','若':'若望福音','宗':'宗徒大事錄','羅':'羅馬書','格前':'格林多前書','格後':'格林多後書','迦':'迦拉達書','弗':'厄弗所書','斐':'斐理伯書','哥':'哥羅森書','得前':'得撒洛尼前書','弟前':'弟茂德前書','弟後':'弟茂德後書','希':'希伯來書','雅':'雅各伯書','伯前':'伯多祿前書','若一':'若望一書','默':'若望默示錄','詠':'聖詠','箴':'箴言','依':'依撒意亞','耶':'耶肋米亞','創':'創世紀','出':'出谷紀','智':'智慧篇','德':'德訓篇','約':'約伯傳'};
  const DASH='[－–—~～\\-]';
  return (t,bookKey=book?.dataset.key,readNames=false)=>{
    if(!t)return t;
    t=t.replace(/https?:\/\/\S+/g,'').replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xFEE0)).replace(/[：:]\s*(?=\d+[：:]\d)/g,'：');
    const hadF=hasF.test(t);
    const glosses=[];
    if(readNames){
      t=t.replace(new RegExp(NAME_GLOSS,'gu'),(_,name,gloss)=>{
        glosses.push(gloss);
        return name+String.fromCodePoint(0xF0000+glosses.length-1);
      });
    }
    /* a foreign word glossed in brackets, 名字 Lucia 與 lux（光明）: only the gloss is read */
    t=t.replace(new RegExp('['+FL+'][\\s'+FL+'\'’.\\-]*\\s*[（(]([^（()）]*)[)）]','g'),(m,inner)=>HAN.test(inner)&&!hasF.test(inner)?'「'+inner.trim()+'」':m);
    /* bracketed notes: foreign names in brackets are dropped; the rest is read as an aside between commas */
    t=t.replace(/[（(]([^（()）]*)[)）]/g,(m,inner)=>{
      let s=inner;if(hasF.test(s))s=noF(s);
      s=s.replace(/^[\s，、,;；:：]+|[\s，、,;；:：]+$/g,'');
      if(!s||(!HAN.test(s)&&!/\d/.test(s)))return '';
      if(hasF.test(inner)&&(/^(的|源自|也稱|又稱|或|和|即|原文)/.test(s)||/^[\u3400-\u9fff]{0,4}文$/.test(s)))return '';
      return '，'+s+'，'});
    /* foreign words in running text: a short clause left with only a label (德文名為、拉丁文) is dropped */
    if(hasF.test(t))t=t.split(/([，。；：！？、])/).map((c,i)=>{if(i%2||!hasF.test(c))return c;const s=noF(c).trim();const h=(s.match(/[\u3400-\u9fff]/g)||[]).length;
      return (!h||(h<=6&&/(名為|名叫|稱為|稱作|叫作|叫|原文|寫作|文|和|與|或|即|為)$/.test(s)))?'':s}).join('');
    /* scripture references: 路 12:11–12 → 路加福音十二章十一到十二節 */
    t=t.replace(/(^|[^\u3400-\u9fff])(格前|格後|得前|弟前|弟後|伯前|若一|[瑪谷路若宗羅迦弗斐哥希雅默詠箴依耶創出智德約])\s*(?=\d+[:：]\d)/g,(m,a,b)=>a+'《'+BK[b]+'》');
    t=t.replace(/(\d+)[:：](\d+)(?:\s*[－–—~～\-]\s*(\d+))?/g,(m,c,v,w)=>cn(+c)+'章'+cn(+v)+(w?'到'+cn(+w):'')+'節');
    /* years: 931－950年 → 九三一年到九五零年; 1597年 → 一五九七年 */
    t=t.replace(new RegExp('(\\d{3,4})\\s*年?\\s*(?:'+DASH+'|至|到)\\s*(\\d{3,4})\\s*年','g'),(m,a,b)=>yearNum(a)+'年到'+yearNum(b)+'年');
    t=t.replace(/(\d{3,4})(?=\s*年)/g,(m,a)=>yearNum(a));
    t=t.replace(/(^|[^\d.])(1\d{3}|20\d{2})(?![\d.%])/g,(m,a,b)=>a+yearNum(b));
    /* other numbers */
    t=t.replace(new RegExp('(\\d+)\\s*'+DASH+'\\s*(\\d+)','g'),'$1到$2');
    t=t.replace(/(\d+)\s*[%％]/g,(m,a)=>'百分之'+cn(+a));
    t=t.replace(/(\d+)\.(\d+)/g,(m,a,b)=>cn(+a)+'點'+yr(b));
    t=t.replace(/\d+/g,(m,o,s)=>(m==='2'&&/^[位個人次天名座本種隻件條歲年週周倍]/.test(s.slice(o+1)))?'兩':cn(+m));
    /* symbols */
    t=t.replace(/\s*[｜|]\s*/g,'，').replace(/[·・‧•]/g,'').replace(/\s*(——|—|──)\s*/g,'，').replace(/([\u3400-\u9fff])\s*[－–\-]\s*(?=[\u3400-\u9fff])/g,'$1')
      .replace(/\s*[／/]\s*/g,'或').replace(/\s*[＆&]\s*/g,'和').replace(/[～~※＊*#＃]/g,'').replace(/(?<=[\u3400-\u9fff])[．.](?=[\u3400-\u9fff])/g,'');
    /* tidy up */
    t=t.replace(/《\s*》|「\s*」|『\s*』|“\s*”/g,'').replace(/([\u3400-\u9fff，。、：；！？「」『』《》])\s+/g,'$1').replace(/\s+(?=[\u3400-\u9fff，。、：；！？「」『』《》])/g,'')
      .replace(/[，、]+(?=[，、。：；！？」』》）])/g,'').replace(/([「『《：；])[，、]+/g,'$1').replace(/[：；]+(?=[。！？])/g,'').replace(/，{2,}/g,'，')
      .replace(/^[\s，、：；。]+/,'').replace(/[，、]+$/,'').replace(/\s{2,}/g,' ').trim();
    t=t.replace(/([！？])[。．]+/g,'$1');
    t=window.SaintPronunciation?.apply(t,bookKey)??t;
    if(hadF&&/^[\u3400-\u9fff]{0,6}[：:]?$/.test(t))return '';
    return glosses.length?t.replace(/[\u{F0000}-\u{FFFFD}]/gu,marker=>{
      const index=marker.codePointAt(0)-0xF0000;
      return glosses[index]?'（'+glosses[index]+'）':marker;
    }):t;
  };
})();
window.__sayFix=sayFix;
/* what is read: the text blocks of the book in order */
const speechText=el=>el.dataset.say||el.textContent;
const cleanSpeech=(el)=>{
  /* data-say is the optional speech-only text of this specific block. */
  const narrate=t=>sayFix(t,book?.dataset.key,true);
  if(el.classList.contains('card')){
    if(el.dataset.say)return narrate(el.dataset.say);
    const C=/[\u3400-\u9fff]/,b=el.querySelector('b'),bt=b?speechText(b).trim():'';
    const parts=[...el.querySelectorAll('p')].map(p=>{
      if(p.dataset.say)return p.dataset.say;
      const k=p.querySelector('span'),v=p.textContent.slice(k?k.textContent.length:0).trim();
      return C.test(v)?(k?speechText(k).trim()+'：':'')+v:''
    }).filter(Boolean);
    if(C.test(bt))parts.unshift(bt);
    return narrate(parts.join('，'));
  }
  let t=speechText(el);
  if(/^H[234]$/.test(el.tagName))t=t.replace(/^\s*\d+(\.\d+)*\.?\s*/,'').replace(/^[一二三四五六七八九十]+、/,'').replace(/[。：]?\s*$/,'。');
  if(el.tagName==='DT'){
    const dd=el.nextElementSibling;
    if(dd)t+='：'+speechText(dd).trim();
  }
  t=narrate(t.replace(/開啟來源網頁/g,'').replace(/\s+/g,' ').trim());
  if(el.classList.contains('label'))t=t.replace(/[《》]/g,'').replace(/[：:]?$/,'：');
  return t;
};
const SAY_SEL='.wrap p,.wrap li,.wrap h2,.wrap h3,.wrap h4,.wrap dt,.wrap blockquote,.wrap .card';
const sayKey=el=>[...book.querySelectorAll(SAY_SEL)].indexOf(el);
window.__ttsDump=()=>{buildItems();return tts.items.map(el=>({k:sayKey(el),t:cleanSpeech(el)}))};
const buildItems=(keepPlace)=>{
  const cur=tts.items[tts.i];
  tts.items=[...book.querySelectorAll(SAY_SEL)].filter(el=>{
    if(el.closest('.toc,.booknav,.end,.facts'))return false;
    if(el.classList.contains('meta')&&(el===book.querySelector('.wrap .meta')||el.textContent.includes('｜')))return false;
    if(el.closest('.card')&&el!==el.closest('.card'))return false;
    if(tts.skipRefs&&el.closest('.refs,#'+book.dataset.key+'-refs'))return false;
    if(tts.skipRefs){const sec=el.closest('section');const h=sec&&sec.querySelector('h2');if(h&&/參考資料|資料來源|史料說明|史料補充/.test(h.textContent))return false}
    if(el.tagName==='H1')return false;
    {const lab=x=>x&&/^\s*(中文)?近似發音[：:]?\s*$/.test(x.textContent);if(lab(el)||lab(el.previousElementSibling))return false}  /* the Chinese-letter spelling of Greek or Hebrew sounds like nonsense when spoken */
    if(el.tagName==='H2'){const sec=el.closest('section');if(sec&&![...sec.querySelectorAll('p,li,blockquote,.card')].some(x=>!x.closest('.facts,.toc')&&/[\u3400-\u9fff]/.test(x.textContent)))return false}
    if(/^H[34]$/.test(el.tagName))return false;  /* sub-headings are not read, only the chapter heading (H2) */
    if(el.classList.contains('label')){const n=el.nextElementSibling;if(n&&!/[\u3400-\u9fff]/.test(cleanSpeech(n)))return false}
    if(el.tagName==='P'&&/[：:]\s*$/.test(el.textContent)&&el.textContent.trim().length<=12){const n=el.nextElementSibling;if(!n||!/[\u3400-\u9fff]/.test(cleanSpeech(n)))return false}  /* a heading like 希臘原文： whose text is not read */
    return /[\u3400-\u9fff]/.test(cleanSpeech(el));
  });
  if(keepPlace&&cur){const k=tts.items.indexOf(cur);tts.i=k>=0?k:Math.min(tts.i,tts.items.length-1)}
};
const MAXP=60;
/* pauses between pieces (ms) */
const GAP_SENT=0;     /* between sentences in one paragraph (0 = next sentence is queued, no gap) */
const GAP_PARA=200;   /* between paragraphs */
const GAP_HEAD=500;   /* after a chapter heading */
const GAP_QUOTE=300;  /* before and after a scripture quote */
const GAP_NAME=150;   /* after a Chinese personal name followed by its English name */
const gapMs=ms=>ms;
const endingName=new RegExp(NAME_GLOSS+String.raw`[，、：:,。！？；!?;…」』”’)]*\s*$`,'u');
const endsName=t=>endingName.test(t);
/* Pause after spoken chapter and verse numbers, including verse ranges.
   Split before short sentences are joined and never queue across this boundary. */
const GAP_SCRIPTURE=500;
const scriptureEnd=/第?[零〇一二兩三四五六七八九十百千]+章第?[零〇一二兩三四五六七八九十百千]+(?:[到至][零〇一二兩三四五六七八九十百千]+)?節[，、：:,。！？；!?;…」』”’）)]*\s*/;
const endsScripture=new RegExp(scriptureEnd.source+'$');
const splitParts=t=>{
  const parts=[];
  let start=0;
  for(const match of t.matchAll(new RegExp(scriptureEnd.source,'g'))){
    const end=match.index+match[0].length;
    parts.push(...splitSpeechBlock(t.slice(start,end)));
    start=end;
  }
  if(start<t.length)parts.push(...splitSpeechBlock(t.slice(start)));
  return parts;
};
const splitSpeechBlock=t=>{
  /* one sentence per piece; split after Chinese personal names followed by English names */
  const out=[],nameRe=new RegExp(NAME_GLOSS,'gu');
  for(const sentence of (t.match(/[^。！？；!?;…\n]+[。！？；!?;…」』”’）)]*|[。！？；!?;…」』”’）)]+/g)||[])){
    if(!sentence.trim())continue;
    const segments=[];let last=0;
    for(const m of sentence.matchAll(nameRe)){const end=m.index+m[0].length;segments.push(sentence.slice(last,end));last=end}
    segments.push(sentence.slice(last));
    for(const part of segments){
      if(!part)continue;
      if(part.length<=MAXP){out.push(part);continue}
      const name=part.match(endingName);
      const spoken=name?part.slice(0,name.index):part;
      let buf='';
      for(let c of (spoken.match(/[^，、：:,]+[，、：:,]*|[，、：:,]+/g)||[spoken])){
        if((buf+c).length>MAXP&&buf){out.push(buf);buf=''}
        while(c.length>MAXP&&!buf){out.push(c.slice(0,MAXP));c=c.slice(MAXP)}
        buf+=c;
      }
      if(buf.trim())out.push(buf);
      if(name)out.push(name[0]);
    }
  }
  /* a lone closing mark or very short tail joins the sentence before it */
  const res=[];for(const x of out){if(res.length&&!/[\u3400-\u9fff0-9]/.test(x))res[res.length-1]+=x;else res.push(x)}
  /* short sentences are spoken together, but preserve a pause after an English personal-name gloss */
  const joined=[];let acc='';
  for(const x of res){
    if(acc&&(acc+x).length>MAXP){joined.push(acc);acc=x}else acc+=x;
    if(endsName(x)){if(acc.trim())joined.push(acc);acc=''}
  }
  if(acc.trim())joined.push(acc);
  return joined;
};
const curItemCh=()=>{const el=tts.items[tts.i];return el?el.closest('section'):null};
const status=()=>{
  const el=tts.items[tts.i];const ch=el&&el.closest('section')?.querySelector('h2')?.textContent;
  $('tState').textContent=tts.playing?'朗讀中':(tts.on?'已暫停':'語音導讀');
  let extra='';
  if(tts.sleepAt){const m=Math.max(0,Math.ceil((tts.sleepAt-Date.now())/60000));extra='・'+m+' 分鐘後停止'}
  else if(tts.sleepCh)extra='・本章結束後停止';
  $('tNow').textContent=(ch||book?.dataset.name||'')+extra;
  $('tPlayIcon').innerHTML=tts.playing?'<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>':'<path d="M8 5v14l11-7z"/>';
  $('tPlay').setAttribute('aria-label',tts.playing?'暫停':'播放');
};
/* Align the spoken UTF-16 offsets to the display text in document order.
   Exact runs anchor replacements (names, numbers and pronunciation overrides). */
const speechMap=(el,parts)=>{
  const nodes=[],ends=[];
  let display='';
  const dd=el.tagName==='DT'&&el.nextElementSibling;
  for(const block of dd?[el,dd]:[el]){
    const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      if(!node.length||!node.parentElement.getClientRects().length)continue;
      nodes.push(node);display+=node.data;ends.push(display.length);
    }
  }
  const spoken=parts.join(''),n=spoken.length,m=display.length,anchors=[];
  if(spoken===display){
    for(let i=0;i<n;i++)anchors.push([i,i]);
  }else if(n*m<=2000000){
    const rows=Array.from({length:n+1},()=>new Uint32Array(m+1));
    for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--){
      rows[i][j]=spoken[i]===display[j]?1+rows[i+1][j+1]:Math.max(rows[i+1][j],rows[i][j+1]);
    }
    for(let i=0,j=0;i<n&&j<m;){
      if(spoken[i]===display[j]){anchors.push([i++,j++]);continue}
      if(rows[i+1][j]>=rows[i][j+1])i++;else j++;
    }
  }
  const offsets=new Uint32Array(n);
  let i=0,prev=-1;
  for(const [a,b] of [...anchors,[n,m]]){
    const start=Math.min(b,prev+1),span=Math.max(0,b-start);
    for(let k=i;k<a;k++)offsets[k]=Math.min(m-1,start+Math.floor((k-i)*span/Math.max(1,a-i)));
    if(a<n)offsets[a]=b;
    i=a+1;prev=b;
  }
  const range=document.createRange();
  const setPoint=(method,index)=>{
    const k=ends.findIndex(end=>end>index);
    if(k<0)return false;
    range[method](nodes[k],index-(ends[k-1]||0));
    return true;
  };
  const rects=(first,last)=>{
    if(!m||first>=n||!setPoint('setStart',offsets[first]))return [];
    const end=offsets[Math.min(n-1,last)];
    if(end+1===m)range.setEnd(nodes.at(-1),nodes.at(-1).length);
    else if(!setPoint('setEnd',end+1))return [];
    return [...range.getClientRects()].filter(r=>r.width>0&&r.height>0);
  };
  return {el,rects};
};
let handScroll=false,followMap=null,followPart=null,followFrame=0,followScroll=null;
const returnSpeech=document.createElement('button');
returnSpeech.id='tReturn';
returnSpeech.type='button';
returnSpeech.textContent='回到朗讀處';
returnSpeech.hidden=true;
player.prepend(returnSpeech);
const showReturn=()=>{returnSpeech.hidden=!(tts.on&&tts.follow&&handScroll)};
const suspendFollow=()=>{if(tts.on&&tts.follow&&followPart){handScroll=true;showReturn()}};
const followOn=()=>{
  handScroll=false;
  if(!tts.follow){tts.follow=true;put('tts-follow','1');$('tFollow').setAttribute('aria-checked',true)}
  showReturn();
};
const bandOf=()=>{
  const view=window.visualViewport,header=document.querySelector('.topbar').getBoundingClientRect();
  const top=view?.offsetTop||0,bottom=top+(view?.height||innerHeight);
  return {t:Math.max(top,header.bottom)+6,b:Math.min(bottom,player.getBoundingClientRect().top)-6};
};
const keepReading=()=>{
  if(!tts.on||!tts.follow||handScroll||!followPart)return;
  const {el,start,length}=followPart;
  if(!el.isConnected||el!==tts.items[tts.i])return;
  const g=bandOf(),height=g.b-g.t;
  if(height<20)return;
  const glyph=index=>{
    const active=start+Math.min(length-1,index);
    return followMap.rects(active,active);
  };
  let rects=tts.bound>=0?glyph(tts.bound):followMap.rects(start,start+length-1);
  if(!rects.length)return;
  if(tts.bound<0&&Math.max(...rects.map(r=>r.bottom))-Math.min(...rects.map(r=>r.top))>height){
    // Estimate position only when a voice emits no boundaries and the part cannot fit.
    // This estimate never changes the playback offset.
    const elapsed=tts.uStart?Date.now()-tts.uStart:0;
    rects=glyph(Math.floor(elapsed*0.0035*(tts.uRate||1)));
    if(!rects.length)return;
  }
  const top=Math.min(...rects.map(r=>r.top)),bottom=Math.max(...rects.map(r=>r.bottom));
  if(top>=g.t&&bottom<=g.b)return;
  const cushion=Math.min(30,Math.max(0,(height-(bottom-top))/2));
  const delta=top<g.t?top-g.t-cushion:bottom-g.b+cushion;
  const max=Math.max(0,document.documentElement.scrollHeight-innerHeight);
  const y=Math.max(0,Math.min(max,scrollY+delta));
  if(Math.abs(y-scrollY)<1)return;
  followScroll=y;
  scrollTo({top:y,behavior:'instant'});
};
const requestFollow=()=>{
  if(followFrame)return;
  followFrame=requestAnimationFrame(()=>{followFrame=0;keepReading()});
};
returnSpeech.addEventListener('click',()=>{followOn();requestFollow()});
$('tFollow').addEventListener('click',()=>{handScroll=false;showReturn();requestFollow()});
for(const event of ['touchmove','wheel']){
  window.addEventListener(event,e=>{
    if(!e.target.closest?.('.player,.sheet,.drawer,.findbar,.recap,.fabs,#fabs'))suspendFollow();
  },{passive:true});
}
window.addEventListener('keydown',e=>{
  if(!e.defaultPrevented&&['ArrowDown','ArrowUp','PageDown','PageUp','Home','End',' '].includes(e.key)&&
     !e.target.closest?.('button,input,select,textarea,[contenteditable]'))suspendFollow();
});
window.addEventListener('scroll',()=>{
  const y=followScroll;followScroll=null;
  if(y!==null&&Math.abs(scrollY-y)<2)return;
  if(tts.playing)suspendFollow();
},{passive:true});
window.addEventListener('resize',requestFollow);
window.visualViewport?.addEventListener('resize',requestFollow);
window.visualViewport?.addEventListener('scroll',requestFollow);
const followResize=new ResizeObserver(entries=>{
  if(entries.some(entry=>entry.target===player)&&tts.on)setPh();
  requestFollow();
});
followResize.observe(player);
setInterval(()=>{if(tts.playing)keepReading()},180);
const highlight=()=>{
  book.querySelectorAll('.speaking').forEach(e=>e.classList.remove('speaking'));
  const el=tts.items[tts.i];if(!el)return;
  const hl=el.tagName==='DT'?[el,el.nextElementSibling]:[el];hl.forEach(e=>e&&e.classList.add('speaking'));

};
/* recorded narration: one MP3 per paragraph, played with an <audio> element */
if(window.__fillVoices)window.__fillVoices();
const A=new Audio();A.preload='auto';try{A.preservesPitch=true;A.webkitPreservesPitch=true}catch(e){}
const pre=[];
const ms=()=>{try{if(!('mediaSession' in navigator))return;const el=tts.items[tts.i],sec=el&&el.closest('section'),h=sec&&sec.querySelector('h2');
  navigator.mediaSession.metadata=new MediaMetadata({title:h?h.textContent:'',artist:(book.querySelector('h1')||{}).textContent||'',album:'聖人傳記'});
  navigator.mediaSession.playbackState=tts.playing?'playing':'paused'}catch(e){}};
const stopSpeech=()=>{tts.gen++;tts.uStart=0;tts.pre=null;clearTimeout(watch);if(synth)synth.cancel();if(!A.paused)A.pause()};
/* iOS only lets a page speak if the first speak() happens inside a tap: call this at the top of every tap that starts speech */
let unlocked=false;
const unlock=()=>{if(!A.dataset.ok){A.dataset.ok=1;A.src='data:audio/wav;base64,UklGRl4RAABXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YToRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';A.play().catch(()=>{})}if(unlocked||!synth)return;try{const u=new SpeechSynthesisUtterance(' ');u.volume=0;u.rate=2;synth.speak(u);unlocked=true}catch(e){}};
let watch=0;
/* An OS/browser interruption is not a completed sentence. Replay from the last confirmed boundary, or the beginning of this part when none is available. */
const interruptedSpeech=()=>{
  if(!tts.playing)return;
  if(tts.bound<0)tts.uStart=0;
  pause();
  $('tNow').textContent='朗讀已中斷，已保留進度。點選播放即可繼續。';
  $('tNow').style.whiteSpace='normal';
};
const noSound=()=>{pause();player.classList.add('open');$('tMore').setAttribute('aria-expanded',true);setTimeout(setPh,300);$('tNow').textContent='沒有聽到聲音？請確認手機不是靜音，或改用 Safari、Chrome 打開本頁（LINE 可點右下角選單選「使用預設瀏覽器開啟」）。';$('tNow').style.whiteSpace='normal'};
const markItem=el=>{highlight();status();const sec=el.closest('section'),h=sec&&sec.querySelector('h2');
  {const r=readable.includes(el)?el:readable.find(x=>x===el||!!(el.compareDocumentPosition(x)&Node.DOCUMENT_POSITION_FOLLOWING));
   if(r){const pct=Math.round(Math.min(1,(el.getBoundingClientRect().top+scrollY)/Math.max(1,document.documentElement.scrollHeight-innerHeight))*100);put(posKey(),posOf(r)+'|'+Math.max(1,pct)+'|'+(h?h.textContent:''))}}
  put('listen-'+book.dataset.key,sayKey(el)+'^'+snipOf(el)+'|'+(h?h.textContent.replace(/^[一二三四五六七八九十]+、/,''):''))};
const speakPart=()=>{
  if(!tts.playing)return;
  if(tts.sleepAt&&Date.now()>=tts.sleepAt){pause();tts.sleepAt=0;segPick($('tSleep'),'s','0');$('tNow').textContent='定時已到，已停止朗讀';return}
  const el=tts.items[tts.i];
  if(!el){pause();put('listen-'+book.dataset.key,'');tts.i=0;$('tNow').textContent='全書朗讀完畢';return}
  if(tts.pi===0){
    if(tts.sleepCh&&tts.startCh&&el.closest('section')!==tts.startCh){pause();tts.sleepCh=false;segPick($('tSleep'),'s','0');$('tNow').textContent='本章已朗讀完畢';return}
    tts.parts=splitParts(cleanSpeech(el));markItem(el);
  }
  const full=tts.parts[tts.pi];
  if(!full){tts.i++;tts.pi=0;tts.off=0;speakPart();return}
  const off=Math.min(tts.off||0,full.length);const text=full.slice(off);
  if(!text.trim()){tts.off=0;tts.pi++;if(tts.pi>=tts.parts.length){tts.i++;tts.pi=0}speakPart();return}
  if(followMap?.el!==el||tts.pi===0&&off===0)followMap=speechMap(el,tts.parts);
  const start=tts.parts.slice(0,tts.pi).reduce((sum,part)=>sum+part.length,0)+off;
  followPart={el,start,length:text.length};
  followResize.disconnect();followResize.observe(player);followResize.observe(el);
  const gen=tts.gen,pre=tts.pre;tts.pre=null;
  /* the sentence after this one in the same paragraph */
  const nextSent=()=>{if(gen!==tts.gen||!tts.playing)return;const prev=tts.parts[tts.pi];tts.uStart=0;tts.off=0;tts.pi++;if(tts.pi>=tts.parts.length){tts.i++;tts.pi=0;const h=/^H[234]$/.test(el.tagName),nx=tts.items[tts.i],q=el.tagName==='BLOCKQUOTE'||(nx&&nx.tagName==='BLOCKQUOTE');later(endsScripture.test(prev)?GAP_SCRIPTURE:h?GAP_HEAD:q?GAP_QUOTE:GAP_PARA)}else if(endsScripture.test(prev))later(GAP_SCRIPTURE);else if(endsName(prev))later(GAP_NAME);else if(GAP_SENT)later(GAP_SENT);else speakPart()};
  const later=d=>setTimeout(()=>{if(gen===tts.gen&&tts.playing)speakPart()},gapMs(d));
  const makeU=(t,i,pi)=>{
    const v=new SpeechSynthesisUtterance(t);const cur=()=>gen===tts.gen&&tts.i===i&&tts.pi===pi&&tts.keep===v;
    v.lang=tts.voice?tts.voice.lang:'zh-TW';if(tts.voice)v.voice=tts.voice;v.rate=tts.rate;v.pitch=tts.pitch;
    v.onstart=()=>{if(cur()){clearTimeout(watch);tts.uStart=Date.now()}};
    v.onboundary=e=>{if(cur()&&Number.isInteger(e.charIndex)&&e.charIndex>=0&&e.charIndex<t.length){tts.bound=e.charIndex;requestFollow()}};
    v.onend=()=>{if(cur()){clearTimeout(watch);nextSent()}};
    v.onerror=e=>{
      if(gen!==tts.gen)return;
      if(tts.pre&&tts.pre.u===v){tts.pre.failed=true;return}
      if(!cur())return;
      clearTimeout(watch);
      if(e.error==='not-allowed'){if(tts.bound<0)tts.uStart=0;noSound();return}
      interruptedSpeech();
    };
    return v;
  };
  let u;
  tts.uText=text;tts.bound=-1;tts.uStart=0;tts.uRate=tts.rate;requestFollow();
  if(pre&&!pre.failed&&pre.gen===gen&&pre.i===tts.i&&pre.pi===tts.pi&&!off){u=pre.u;tts.keep=u;tts.uStart=Date.now()}  /* already waiting in the speech queue */
  else{u=makeU(text,tts.i,tts.pi);tts.keep=u;try{synth.speak(u)}catch{interruptedSpeech();return}}
  /* put the next sentence of this paragraph in the queue now, so it follows without a gap */
  if(!GAP_SENT&&!endsScripture.test(tts.parts[tts.pi])&&!endsName(tts.parts[tts.pi])&&tts.pi+1<tts.parts.length&&tts.parts[tts.pi+1].trim()){const u2=makeU(tts.parts[tts.pi+1],tts.i,tts.pi+1);tts.pre={u:u2,gen,i:tts.i,pi:tts.pi+1};try{synth.speak(u2)}catch{tts.pre.failed=true}}
  clearTimeout(watch);watch=setTimeout(()=>{if(gen===tts.gen&&tts.playing&&!tts.uStart&&!synth.speaking)interruptedSpeech()},5000);
};
const restartPart=(delay=150)=>{
  stopSpeech();
  const generation=tts.gen;
  setTimeout(()=>{if(tts.gen===generation)speakPart()},delay);
};
/* Keep the last word boundary when pausing or changing playback settings. */
const rememberSpeechOffset=()=>{
  const t=tts.uText||'';let pos=0;
  if(t&&tts.uStart){
    pos=tts.bound>=0?tts.bound:Math.floor((Date.now()-tts.uStart)/1000*4.2*(tts.uRate||1));
    pos=Math.max(0,Math.min(pos,t.length));
    const head=t.slice(0,pos),m=head.match(/[，、。；：！？「」『』][^，、。；：！？「」『』]*$/);
    const clause=m?head.length-m[0].length+1:0;
    if(pos-clause<=10)pos=clause;            /* near the clause start: begin the clause again */
    else{                                     /* deep in a long clause: begin at a whole word, never mid-word */
      let w=Math.max(clause,pos-2);
      try{const want=w,seg=new Intl.Segmenter('zh-TW',{granularity:'word'});for(const x of seg.segment(t)){if(x.index>want)break;w=x.index}}catch(e){}
      pos=Math.max(clause,w);
    }
  }
  tts.off=(tts.off||0)+pos;
};
const resumePart=()=>{
  if(!tts.playing)return;
  rememberSpeechOffset();
  restartPart(60);
};
let rateT=0;
const liveRate=r=>{tts.rate=r;showRate(r);clearTimeout(rateT);rateT=setTimeout(()=>{if(tts.playing&&Math.abs(tts.rate-(tts.uRate||0))>0.001)resumePart()},350)};
const play=()=>{unlock();$('tNow').style.whiteSpace='';if(!synth){$('tNow').textContent='這個瀏覽器不支援語音朗讀';return}if(!tts.items.length)buildItems();tts.playing=true;document.body.classList.add('playing');status();restartPart();ms()};
const pause=()=>{if(tts.playing)rememberSpeechOffset();tts.playing=false;stopSpeech();status();ms()};
const startAt=(el)=>{handScroll=false;followPart=null;showReturn();buildItems();let k=tts.items.indexOf(el);if(k<0){k=tts.items.findIndex(x=>x===el||!!(el.compareDocumentPosition(x)&Node.DOCUMENT_POSITION_FOLLOWING));if(k<0)k=0}tts.i=k;tts.pi=0;tts.off=0;if(tts.sleepCh)tts.startCh=curItemCh();play()};
const fromView=()=>{buildItems();const k=tts.items.findIndex(el=>el.getBoundingClientRect().bottom>80);return tts.items[k<0?0:k]};
const setPh=()=>root.style.setProperty('--ph',player.offsetHeight+'px');
/* the player bar shows as soon as a book opens; reading aloud starts only when a button on it is pressed */
const showBar=()=>{if(!book||tts.on)return;player.classList.add('on');document.body.classList.add('barshown');setPh();status()};
const openPlayer=()=>{tts.on=true;player.classList.add('on');document.body.classList.add('playing');setPh();status()};
const closePlayer=()=>{pause();tts.on=false;handScroll=false;followPart=null;followMap=null;showReturn();player.classList.remove('on','open');document.body.classList.remove('barshown');$('tMore').setAttribute('aria-expanded',false);document.body.classList.remove('playing');book&&book.querySelectorAll('.speaking').forEach(e=>e.classList.remove('speaking'));tts.items=[]};
const seekTo=el=>{buildItems();let k=tts.items.indexOf(el);if(k<0)k=Math.max(0,tts.items.findIndex(x=>!(x.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING)));tts.i=k;tts.pi=0;tts.off=0;highlight();status()};
const offerListen=()=>{const here=fromView(),s=(get('listen-'+book.dataset.key)||'').split('|');let el=null;
  if(s.length===2&&s[0]!==''){const all=[...book.querySelectorAll(SAY_SEL)];el=s[0].includes('^')?placeOf(all,s[0],s[1]):(all[+s[0]]||null);if(el&&chOf(el))s[1]=chOf(el).replace(/^[一二三四五六七八九十]+、/,'')}
  if(!el||Math.abs(el.getBoundingClientRect().top)<innerHeight){startAt(el||here);return}
  seekTo(here);$('toastT').textContent='上次聽到「'+s[1]+'」';$('tGo').textContent='繼續上次';$('tNo').textContent='從這裡聽';$('tRecap').hidden=true;
  toast.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>toast.classList.remove('on'),20000);
  $('tGo').onclick=()=>{toast.classList.remove('on');startAt(el)};$('tNo').onclick=()=>{toast.classList.remove('on');startAt(here)};$('tX').onclick=()=>toast.classList.remove('on')};
$('openTts').addEventListener('click',()=>{if(!book)return;unlock();closeAll();if(!tts.on){openPlayer();offerListen()}else if(tts.playing)pause();else play()});
/* first press on the shown bar: start the voice reader from where the reader is */
player.addEventListener('click',e=>{if(tts.on||!book)return;const b=e.target.closest('#tPlay,#tBack,#tFwd');if(!b)return;unlock();closeAll();openPlayer();
  const j=window.__jumpTo,jr=j&&j.getBoundingClientRect(),here=j&&jr.bottom>0&&jr.top<innerHeight*.6?j:fromView();window.__jumpTo=null;
  if(b.id==='tPlay'){e.stopPropagation();startAt(here)}else seekTo(here)},true);
$('tPlay').addEventListener('click',()=>{unlock();if(tts.playing)pause();else{if(!tts.items.length){startAt(fromView());return}play()}});
$('tBack').addEventListener('click',()=>{followOn();if(!tts.items.length)buildItems();tts.i=Math.max(0,tts.i-(tts.pi>0?0:1));tts.pi=0;tts.off=0;if(tts.playing)restartPart();else{highlight();status()}});
$('tFwd').addEventListener('click',()=>{followOn();if(!tts.items.length)buildItems();tts.i=Math.min(tts.items.length-1,tts.i+1);tts.pi=0;tts.off=0;if(tts.playing)restartPart();else{highlight();status()}});
$('tMore').addEventListener('click',()=>{const o=player.classList.toggle('open');$('tMore').setAttribute('aria-expanded',o);setTimeout(setPh,300)});
/* swipe the player bar: up opens the voice settings, down folds them */
{let sx=0,sy=0,t0=0,ok=false;
const setOpen=o=>{player.classList.toggle('open',o);$('tMore').setAttribute('aria-expanded',o);setTimeout(setPh,300)};
player.addEventListener('touchstart',e=>{const t=e.touches[0];sx=t.clientX;sy=t.clientY;t0=Date.now();const pm=scroller(e.target);ok=!(pm&&pm.scrollTop>0)&&!e.target.closest('input,select,textarea')},{passive:true});
/* keep the page behind the player still: only a scrollable box inside the player may scroll */
const scroller=el=>{for(;el&&el!==player;el=el.parentElement){const cs=getComputedStyle(el);if(/(auto|scroll)/.test(cs.overflowY)&&el.scrollHeight>el.clientHeight+1)return el}return null};
player.addEventListener('touchmove',e=>{if(!e.cancelable||e.target.closest('input,select,textarea'))return;const t=e.touches[0],dy=t.clientY-sy;const sc=scroller(e.target);
  if(sc&&((dy>0&&sc.scrollTop>0)||(dy<0&&sc.scrollTop+sc.clientHeight<sc.scrollHeight-1)))return;
  e.preventDefault()},{passive:false});
player.addEventListener('touchend',e=>{if(!ok)return;const t=e.changedTouches[0],dx=t.clientX-sx,dy=t.clientY-sy;
  if(Math.abs(dy)<36||Math.abs(dy)<Math.abs(dx)*1.5||Date.now()-t0>800)return;
  const open=player.classList.contains('open');
  if(dy<0&&!open)setOpen(true);else if(dy>0&&open)setOpen(false)},{passive:true});}
$('tStop').addEventListener('click',closePlayer);
$('tClose').addEventListener('click',closePlayer);
const bodyBlock=target=>{
  if(!book||target.closest('a,button,input,select,textarea,label,.player,.findbar,.drawer,.sheet,.fabs,.toc,.cover'))return null;
  const el=target.closest('.wrap p,.wrap li,.wrap h2,.wrap h3,.wrap h4,.wrap dt,.wrap dd,.wrap blockquote,.wrap .card');
  return el&&book.contains(el)?el:null;
};
const bodyTap=(e,el)=>{
  if(!tts.on){tapMenu(e);return}
  if(el)startAt(el.tagName==='DD'?el.previousElementSibling:(el.closest('.card')||el));
};
/* Some touch browsers deliver touch events but no delegated click on a paragraph. */
const readingRoot=$('main');
let paragraphTouch=null;
const pointDistance=(a,b)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
readingRoot.addEventListener('touchstart',e=>{
  const el=bodyBlock(e.target);
  paragraphTouch=el&&e.touches.length===1?{el,point:e.touches[0],time:Date.now()}:null;
},{passive:true});
readingRoot.addEventListener('touchmove',e=>{
  if(paragraphTouch&&(e.touches.length!==1||pointDistance(paragraphTouch.point,e.touches[0])>10))paragraphTouch=null;
},{passive:true});
readingRoot.addEventListener('touchcancel',()=>{paragraphTouch=null},{passive:true});
readingRoot.addEventListener('touchend',e=>{
  const tap=paragraphTouch;
  paragraphTouch=null;
  const point=e.changedTouches[0];
  if(!tap||!point||Date.now()-tap.time>400||pointDistance(tap.point,point)>10||!book?.contains(tap.el))return;
  if(window.getSelection()?.toString().trim())return;
  if(!e.cancelable)return;
  e.preventDefault();
  bodyTap({target:e.target,clientX:point.clientX,clientY:point.clientY},tap.el);
},{passive:false});
document.addEventListener('click',e=>{
  if(e.target.closest('.startlisten')){
    unlock();openPlayer();buildItems();tts.i=0;tts.pi=0;tts.off=0;followOn();play();return;
  }
  if(!book||e.target.closest('#tapPop,#noteBox'))return;
  bodyTap(e,bodyBlock(e.target));
});
setInterval(()=>{if(tts.playing&&tts.sleepAt)status()},20000);
document.addEventListener('visibilitychange',()=>{
   if(!tts.playing||!synth)return;
   if(synth.paused){try{synth.resume()}catch{interruptedSpeech()}}
   if(!document.hidden&&tts.uStart&&!synth.speaking&&!synth.pending)interruptedSpeech();
 });
addEventListener('resize',()=>{if(tts.on)setPh()});
if(!synth){$('tNote').textContent='這個瀏覽器不支援語音朗讀。請改用手機內建的 Safari 或 Chrome 打開本頁。'}

/* ================= recap: what have I read so far? ================= */
const recapBox=$('recap');
let sampleFn=null;
(async()=>{try{if(window.claude&&typeof window.claude.use==='function'){sampleFn=await window.claude.use('sample')}}catch(e){sampleFn=null}})();
const recapData=b=>{if(!b._recap){try{b._recap=JSON.parse(b.querySelector('.recapdata').textContent)}catch(e){b._recap={}}}return b._recap};
const before=(a,b)=>!!(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING);
let recapCtx=null;
const openRecap=(el,fromSaved)=>{
  if(!book)return;
  if(!el)el=anchor()[0]||book.querySelector('.wrap h2');
  const data=recapData(book);
  const secs=[...book.querySelectorAll('.wrap section[id]')];
  let cur=el.closest('section[id]')||secs[secs.length-1];
  const ci=secs.indexOf(cur);
  const done=secs.slice(0,Math.max(0,ci));
  const curTitle=cur.querySelector('h2').textContent;
  const passedSubs=[...cur.querySelectorAll('h3')].filter(h=>h===el||before(h,el));
  const s=(get(posKey())||'').split('|');
  const pct=fromSaved&&s.length===3?s[1]:Math.round(Math.min(1,scrollY/Math.max(1,document.documentElement.scrollHeight-innerHeight))*100);
  let html='<p class="rwhere">'+(fromSaved?'你上次讀到':'你目前讀到')+'《'+esc(book.dataset.name)+'》的 <b>'+esc(curTitle)+'</b>（約 '+pct+'%）。以下是前面內容的重點。</p>';
  html+='<div id="rAiOut"></div>';
  const doneWith=done.filter(sec=>data[sec.id]);
  if(doneWith.length){
    html+='<span class="rlabel">已讀完的章節</span>';
    doneWith.forEach(sec=>{html+='<h3>'+esc(sec.querySelector('h2').textContent)+'</h3><p>'+esc(data[sec.id])+'</p>'});
  }else{
    html+='<span class="rlabel">你才剛開始</span><p>你還在讀第一章，前面還沒有讀完的章節。這本書的主角是：'+esc(document.querySelector('.bookcard[data-key="'+book.dataset.key+'"] .btext>span')?.textContent||book.dataset.name)+'</p>';
  }
  html+='<span class="rlabel">目前這一章</span><h3>'+esc(curTitle)+'</h3>';
  if(passedSubs.length){html+='<p>你已經讀到這些小節：</p><ul class="rsubs">'+passedSubs.map(h=>'<li>'+esc(h.textContent)+'</li>').join('')+'</ul>'}
  else html+='<p>你剛開始讀這一章。</p>';
  $('rBody').innerHTML=html;$('rBody').scrollTop=0;
  $('rGo').textContent=fromSaved?'繼續閱讀':'回到閱讀';
  $('rAi').hidden=!sampleFn;$('rAi').disabled=false;$('rAi').textContent='用 AI 把前面的內容整理成一段話';
  $('rSpeak').textContent='朗讀提要';
  recapCtx={el,fromSaved,done:doneWith,cur,passedSubs,curTitle};
  closeAll();scrim.classList.add('on');recapBox.classList.add('on');setTimeout(()=>$('rClose').focus({preventScroll:true}),260);
};
const closeRecap=()=>{if(window.__recapSpeaking&&synth){synth.cancel();window.__recapSpeaking=false}recapBox.classList.remove('on');scrim.classList.remove('on')};
$('rClose').addEventListener('click',closeRecap);
scrim.addEventListener('click',()=>{if(recapBox.classList.contains('on'))closeRecap()});
$('rGo').addEventListener('click',()=>{const c=recapCtx;closeRecap();if(c&&c.fromSaved)setTimeout(()=>c.el.scrollIntoView({block:'start',behavior:glide}),150)});
$('dRecap').addEventListener('click',()=>openRecap(null,false));
/* read the recap aloud with the same voice settings as the reader */
$('rSpeak').addEventListener('click',()=>{
  if(!synth){$('rSpeak').textContent='此瀏覽器無法朗讀';return}
  if(window.__recapSpeaking){synth.cancel();window.__recapSpeaking=false;$('rSpeak').textContent='朗讀提要';return}
  unlock();
  if(tts.playing)pause();
  const parts=[];$('rBody').querySelectorAll('.rwhere,#rAiOut .rai,h3,p,li').forEach(e=>{const t=e.classList.contains('rai')?e.firstChild.textContent:e.textContent;if(t.trim())parts.push(...splitParts(sayFix(t.trim())))});
  let k=0;window.__recapSpeaking=true;$('rSpeak').textContent='停止朗讀';
  const go=()=>{if(!window.__recapSpeaking)return;if(k>=parts.length){window.__recapSpeaking=false;$('rSpeak').textContent='朗讀提要';return}
    const u=new SpeechSynthesisUtterance(parts[k++]);u.lang=tts.voice?tts.voice.lang:'zh-TW';if(tts.voice)u.voice=tts.voice;u.rate=tts.rate;u.pitch=tts.pitch;
    u.onend=()=>{
      if(window.__recapU!==u)return;
      if(k<parts.length&&endsScripture.test(parts[k-1]))setTimeout(()=>{if(window.__recapU===u)go()},GAP_SCRIPTURE);
      else go();
    };u.onerror=e=>{if(e.error==='not-allowed'){window.__recapSpeaking=false;$('rSpeak').textContent='無法播放語音';return}if(e.error!=='interrupted'&&e.error!=='canceled')go()};window.__recapU=u;synth.speak(u)};
  synth.cancel();setTimeout(go,150);
});
/* optional: Claude rewrites the recap as one paragraph (only for viewers signed in to Claude) */
$('rAi').addEventListener('click',async()=>{
  if(!sampleFn||!recapCtx)return;
  const c=recapCtx,btn=$('rAi'),out=$('rAiOut');
  const doneText=c.done.map(sec=>'【'+sec.querySelector('h2').textContent+'】'+recapData(book)[sec.id]).join('\n');
  let partial='';
  for(const el of c.cur.querySelectorAll('p,li,h3,h4,dt,dd,blockquote')){if(!(el===c.el||before(el,c.el)))break;partial+=el.textContent.trim()+'\n';if(partial.length>3500)break}
  const prompt='你是天主教聖人傳記的閱讀助理。請只用繁體中文，為一位暫時忘了前面內容的讀者，寫一段約 180 到 250 字的「前情提要」，幫助他接著讀下去。\n要求：只根據下面提供的內容，不可加入任何沒有提到的事實、人名或日期；語氣平實溫和；不要使用條列或標題；最後一句點出讀者接下來正要讀的部分。\n\n書名：'+book.dataset.name+'\n\n已讀完章節的摘要：\n'+(doneText||'（尚未讀完任何一章）')+'\n\n目前章節「'+c.curTitle+'」中已讀到的原文：\n'+(partial||'（剛開始讀這一章）');
  btn.disabled=true;btn.textContent='AI 整理中…';
  out.innerHTML='<span class="rlabel">AI 整理的前情提要</span><div class="rai">思考中…<small>由 Claude 依本書內容即時整理，僅供參考。</small></div>';
  const box=out.querySelector('.rai');
  const setText=t=>{box.firstChild.textContent=t};
  try{
    const r=await sampleFn(prompt,{modelTier:'quick',onText:({text})=>setText(text)});
    setText(r.text||'');btn.textContent='重新整理一次';btn.disabled=false;
  }catch(e){
    const code=e&&e.code;
    if(code==='not_granted'){out.innerHTML='';btn.hidden=true;return}
    setText(code==='rate_limited'?'使用次數暫時太多，請稍後再試。':'暫時無法使用 AI 整理，請稍後再試。');btn.textContent='再試一次';btn.disabled=false;
  }
});

/* original-language details: hidden unless the reader turns them on (speech still reads what can be read) */
const prepareAdvanced=bk=>bk.querySelectorAll('.wrap p.label').forEach(p=>{if(!/原文|拼音|近似發音|直譯|重要詞語/.test(p.textContent))return;p.classList.add('adv');let n=p.nextElementSibling;while(n&&n.matches('blockquote,ul,ol,dl,.cards')){n.classList.add('adv');n=n.nextElementSibling}});
{const b=$('advSw'),set=v=>{document.body.classList.toggle('advon',v);b.setAttribute('aria-checked',v)};set(get('adv')==='1');b.addEventListener('click',()=>{const v=b.getAttribute('aria-checked')!=='true';set(v);put('adv',v?'1':'0')})}

try{if('mediaSession' in navigator){const M=navigator.mediaSession;M.setActionHandler('play',()=>play());M.setActionHandler('pause',()=>pause());M.setActionHandler('nexttrack',()=>$('tFwd').click());M.setActionHandler('previoustrack',()=>$('tBack').click())}}catch(e){}

/* ---- tap a paragraph: listen / highlight / note / copy ---- */
const TAPSEL='.wrap p,.wrap li,.wrap h2,.wrap h3,.wrap h4,.wrap dt,.wrap dd,.wrap blockquote,.wrap .card';
const pid=el=>{let h=5381;const t=el.textContent.trim();for(let i=0;i<t.length;i++)h=(h*33+t.charCodeAt(i))|0;return (h>>>0).toString(36)};
const marksOf=k=>{try{return JSON.parse(get('marks-'+k)||'{}')}catch(e){return{}}};
const saveMarks=(k,m)=>put('marks-'+k,JSON.stringify(m));
const paint=el=>{const bk=el.closest('.book');if(!bk)return;const m=marksOf(bk.dataset.key)[pid(el)]||{};el.classList.toggle('hl',!!m.h);el.classList.toggle('hasnote',!!m.n)};
const prepareBook=bk=>{prepareAdvanced(bk);const m=marksOf(bk.dataset.key);if(!Object.keys(m).length)return;bk.querySelectorAll(TAPSEL).forEach(el=>{if(m[pid(el)])paint(el)})};
const IC={
 say:'<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
 hl:'<path d="M4 20h16"/><path d="M14.5 4.5l5 5L10 19H5v-5z"/>',
 note:'<path d="M5 4h14v12l-4 4H5z"/><path d="M15 20v-4h4"/><path d="M8 9h8M8 12.5h5"/>',
 copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'};
const svg=d=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>';
const pop=document.createElement('div');pop.id='tapPop';pop.hidden=true;document.body.appendChild(pop);
let popEl=null;
const hidePop=()=>{pop.hidden=true;if(popEl)popEl.classList.remove('tapsel');popEl=null};
const tapMenu=e=>{
  if(!pop.hidden){hidePop();return}
  if(e.target.closest('a,button,input,select,label,.player,.findbar,.drawer,.sheet,.fabs,.toc,.cover,.recap'))return;
  const sel=getSelection&&getSelection();if(sel&&String(sel).trim())return;
  let el=e.target.closest(TAPSEL);if(!el||!book.contains(el))return;
  if(el.tagName==='DD')el=el.previousElementSibling||el;el=el.closest('.card')||el;
  popEl=el;el.classList.add('tapsel');
  const m=marksOf(book.dataset.key)[pid(el)]||{};
  pop.innerHTML=(m.n?'<div class="pnote">'+esc(m.n)+'</div>':'')+'<div class="prow">'+
   '<button data-a="say">'+svg(IC.say)+'<span>聆聽</span></button>'+
   '<button data-a="hl">'+svg(IC.hl)+'<span>'+(m.h?'取消劃線':'劃線')+'</span></button>'+
   '<button data-a="note">'+svg(IC.note)+'<span>'+(m.n?'編輯筆記':'筆記')+'</span></button>'+
   '<button data-a="copy">'+svg(IC.copy)+'<span>複製</span></button></div>';
  pop.hidden=false;
  const r=el.getBoundingClientRect(),ph=pop.offsetHeight,pw=pop.offsetWidth,top0=64;
  let y=r.top-ph-8;if(y<top0)y=Math.min(r.bottom+8,innerHeight-ph-12);if(y<top0)y=Math.max(top0,e.clientY+14);
  let x=Math.min(Math.max(8,e.clientX-pw/2),innerWidth-pw-8);
  pop.style.top=y+'px';pop.style.left=x+'px';
};
const noteBox=document.createElement('div');noteBox.id='noteBox';noteBox.hidden=true;
noteBox.innerHTML='<div class="nbin"><div class="nbq" id="nbQ"></div><textarea id="nbT" rows="4" placeholder="寫下你的想法…"></textarea><div class="nbbtn"><button id="nbDel">刪除筆記</button><span></span><button id="nbCancel">取消</button><button id="nbSave" class="pri">儲存</button></div></div>';
document.body.appendChild(noteBox);
let noteEl=null;
const closeNote=()=>{noteBox.hidden=true;noteEl=null};
const setMark=(el,f)=>{const k=book.dataset.key,m=marksOf(k),id=pid(el),o=m[id]||{};f(o);if(!o.h&&!o.n)delete m[id];else m[id]=o;saveMarks(k,m);paint(el)};
pop.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;const el=popEl,a=b.dataset.a;hidePop();if(!el)return;
  if(a==='say'){unlock();openPlayer();const t=el.closest('.card')||el;let s=t;buildItems();if(!tts.items.includes(s)){s=tts.items.find(x=>!(x.compareDocumentPosition(t)&Node.DOCUMENT_POSITION_FOLLOWING)&&x!==t)||t}startAt(s)}
  else if(a==='hl')setMark(el,o=>{o.h=o.h?0:1});
  else if(a==='note'){noteEl=el;const m=marksOf(book.dataset.key)[pid(el)]||{};$('nbQ').textContent=el.textContent.trim().slice(0,80)+(el.textContent.trim().length>80?'…':'');$('nbT').value=m.n||'';$('nbDel').hidden=!m.n;noteBox.hidden=false;setTimeout(()=>$('nbT').focus(),50)}
  else if(a==='copy'){const t=el.textContent.trim();const done=()=>{tapToast('已複製')};if(navigator.clipboard)navigator.clipboard.writeText(t).then(done,()=>{});else{const ta=document.createElement('textarea');ta.value=t;document.body.appendChild(ta);ta.select();try{document.execCommand('copy');done()}catch(_){}ta.remove()}}
});
$('nbSave').addEventListener('click',()=>{if(noteEl){const v=$('nbT').value.trim();setMark(noteEl,o=>{o.n=v})}closeNote()});
$('nbDel').addEventListener('click',()=>{if(noteEl)setMark(noteEl,o=>{o.n=''});closeNote()});
$('nbCancel').addEventListener('click',closeNote);
noteBox.addEventListener('click',e=>{if(e.target===noteBox)closeNote()});
addEventListener('scroll',()=>{if(!pop.hidden)hidePop()},{passive:true});
addEventListener('hashchange',()=>{hidePop();closeNote()});
const tapToast=t=>{let d=$('tapToast');if(!d){d=document.createElement('div');d.id='tapToast';document.body.appendChild(d)}d.textContent=t;d.classList.add('on');clearTimeout(d._t);d._t=setTimeout(()=>d.classList.remove('on'),1400)};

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
