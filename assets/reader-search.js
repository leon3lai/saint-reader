export const esc=t=>t.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function createSearch({$,root,glide,closeAll,ensureBook,getBook}){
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
  clearMarks();if(!getBook())return;
  marks=markIn(getBook().querySelector('.wrap'),term.trim());
  if(!marks.length){$('fcount').textContent=term.trim()?'0 筆':'';return}
  let k=0;
  if(startEl){const j=marks.findIndex(m=>startEl.contains(m));if(j>=0)k=j}
  else{const j=marks.findIndex(m=>m.getBoundingClientRect().top>110);if(j>=0)k=j}
  showHit(k,!startEl);
};
const openFind=(term,startEl)=>{
  closeAll();
  if(!getBook()){$('hq').focus();$('home').querySelector('.hsearch').scrollIntoView({behavior:glide,block:'center'});return}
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

const openPending=()=>{
  const book=getBook();
  if(!book||pendingHit?.key!==book.dataset.key)return false;
  const {ix,term}=pendingHit;pendingHit=null;
  const el=book.querySelectorAll(BLOCKS)[ix];
  setTimeout(()=>{if(getBook()===book)openFind(term,el)},50);
  return true;
};
return {closeFind,openPending};
}
