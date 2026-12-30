export const esc=t=>t.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function createSearch({$,root,glide,closeAll,ensureBook,getBook}){
/* ================= search inside a book ================= */
const findbar=$('findbar'),fq=$('fq');
let marks=[],mi=-1,fT=0;
const SKIP='.toc,.booknav,.end,.cover,script,style,template';
const norm=t=>t.toLowerCase();
const BLOCKS='.wrap p,.wrap li,.wrap h2,.wrap h3,.wrap h4,.wrap dt,.wrap dd,.wrap blockquote,.wrap .card';
const clearMarks=()=>{
  const parents=new Set();
  for(const group of marks)for(const mark of group){
    const parent=mark.parentNode;
    if(parent){parent.replaceChild(document.createTextNode(mark.textContent),mark);parents.add(parent)}
  }
  parents.forEach(parent=>parent.normalize());marks=[];mi=-1;
};
const markIn=(root,term)=>{
  const result=[];
  if(!term)return result;
  const needle=norm(term);
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{
    acceptNode:node=>node.parentElement.closest(SKIP)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT
  });
  // Adjacent text nodes are joined only while they belong to the same nearest
  // readable block. Nested blocks end the preceding run.
  const runs=[];let current=null;
  while(walker.nextNode()){
    const node=walker.currentNode,block=node.parentElement.closest(BLOCKS);
    if(!block||!root.contains(block)){current=null;continue}
    if(!current||current.block!==block){current={block,nodes:[]};runs.push(current)}
    current.nodes.push(node);
  }
  for(const {nodes} of runs){
    const text=nodes.map(node=>node.nodeValue).join(''),lower=norm(text),hits=[];
    for(let at=lower.indexOf(needle);at>=0;at=lower.indexOf(needle,at+needle.length))
      hits.push({start:at,end:at+needle.length,marks:[]});
    let offset=0;
    for(const node of nodes){
      const value=node.nodeValue,start=offset,end=start+value.length;offset=end;
      const ranges=hits.filter(hit=>hit.start<end&&hit.end>start);
      if(!ranges.length)continue;
      const fragment=document.createDocumentFragment();let cursor=0;
      for(const hit of ranges){
        const from=Math.max(0,hit.start-start),to=Math.min(value.length,hit.end-start);
        fragment.append(value.slice(cursor,from));
        const mark=document.createElement('mark');mark.textContent=value.slice(from,to);
        fragment.append(mark);hit.marks.push(mark);cursor=to;
      }
      fragment.append(value.slice(cursor));node.parentNode.replaceChild(fragment,node);
    }
    result.push(...hits.map(hit=>hit.marks).filter(group=>group.length));
  }
  return result;
};
const showHit=(k,smooth=true)=>{
  if(!marks.length){$('fcount').textContent=fq.value.trim()?'0 筆':'';return}
  mi=(k+marks.length)%marks.length;
  for(const group of marks)group.forEach(mark=>mark.classList.remove('now'));
  const group=marks[mi];group.forEach(mark=>mark.classList.add('now'));
  $('fcount').textContent=(mi+1)+' / '+marks.length;
  const r=group[0].getBoundingClientRect(),top=scrollY+r.top-Math.max(140,innerHeight*.35);
  scrollTo({top,behavior:smooth?glide:'instant'});
};
const runFind=(term,startEl)=>{
  clearMarks();if(!getBook())return;
  marks=markIn(getBook().querySelector('.wrap'),term.trim());
  if(!marks.length){$('fcount').textContent=term.trim()?'0 筆':'';return}
  let k=0;
  if(startEl){const j=marks.findIndex(group=>group.some(mark=>startEl.contains(mark)));if(j>=0)k=j}
  else{const j=marks.findIndex(group=>group[0].getBoundingClientRect().top>110);if(j>=0)k=j}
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
const cachedIndexes=new Map();
const pendingIndexes=new Map();
const getIndex=key=>{
 if(cachedIndexes.has(key))return Promise.resolve(cachedIndexes.get(key));
 if(!pendingIndexes.has(key)){
   const pending=downloadIndex(key).finally(()=>pendingIndexes.delete(key));
   pendingIndexes.set(key,pending);
 }
 return pendingIndexes.get(key);
};
let pendingRelease;
const readRelease=async()=>{
 const response=await fetch(new URL('./search-manifest.js',import.meta.url));
 if(!response.ok)throw new Error('search release unavailable');
 const text=(await response.text()).trim(),prefix='export const SEARCH_RELEASE = ';
 if(!text.startsWith(prefix)||!text.endsWith(';'))throw new Error('invalid search release');
 const release=JSON.parse(text.slice(prefix.length,-1));
 if(!release.indexes||!release.fragments)throw new Error('invalid search release');
 return release;
};
const getRelease=()=>pendingRelease??=(readRelease().catch(error=>{
 pendingRelease=undefined;
 throw error;
}));
const downloadIndex=async key=>{
 const release=await getRelease();
 const path='search/'+key+'.json',expected=release.indexes[path];
 if(!expected)throw new Error('missing index');
 const response=await fetch('./'+path);
 if(!response.ok)throw new Error('index unavailable');
 const bytes=await response.arrayBuffer();
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(digest!==expected)throw new Error('index version mismatch');
 const index=JSON.parse(new TextDecoder().decode(bytes));
 if(index.version!==1||index.slug!==key||index.fragment!==release.fragments['books/'+key+'.html']||!Array.isArray(index.entries))throw new Error('invalid index');
 cachedIndexes.set(key,index);
 return index;
};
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
  const loaded=new Map();
  if(t){
    // Global text search is opt-in; opening the shelf or a book never downloads other books.
    hitsBox.hidden=false;hitsBox.textContent='搜尋已列入書目的傳記…';
    const candidates=cards.filter(c=>groups.every(g=>g.some(x=>c.dataset.tags.split('|').includes(x))));
    const results=await Promise.allSettled(candidates.map(c=>getIndex(c.dataset.key)));
    results.forEach((result,i)=>{if(result.status==='fulfilled')loaded.set(candidates[i].dataset.key,result.value)});
    if(generation!==shelfGeneration)return;
    incomplete=results.some(r=>r.status==='rejected');
  }
  cards.forEach(c=>{
    const tags=c.dataset.tags.split('|');
    const okTags=groups.every(g=>g.some(x=>tags.includes(x)));
    if(!okTags){c.hidden=true;return}
    const index=loaded.get(c.dataset.key);
    let okText=!t,list=[];
    if(t){
      if(norm(c.dataset.meta).includes(t))okText=true;
      for(const [ix,tx,ch] of index?.entries||[]){const i=norm(tx).indexOf(t);if(i>=0)list.push([ix,tx,i,ch])}
      if(list.length)okText=true;
    }
    const ok=okText||(!!t&&!index);c.hidden=!ok;if(ok)shown++;
    if(ok&&t&&list.length){
      textHits+=list.length;
      html+='<div class="hitbook"><b>'+esc(c.querySelector('.btext b').textContent)+'<small>內文 '+list.length+' 處</small></b>'+list.slice(0,5).map(([ix,tx,i,ch])=>'<button class="hit" data-k="'+c.dataset.key+'" data-ix="'+ix+'"><small>'+esc(ch)+'</small>'+snippet(tx,i,term.length)+'</button>').join('')+(list.length>5?'<span class="more">還有 '+(list.length-5)+' 處，打開這本書後可用上方的搜尋逐筆查看</span>':'')+'</div>';
    }
  });
  $('shelfEmpty').hidden=shown>0||incomplete;
  $('shelfTitle').textContent=t||n?'書目（'+shown+' 本）':'書目';
  hitsBox.hidden=!html&&!incomplete;hitsBox.innerHTML=(html?'<h3>內文搜尋結果（共 '+textHits+' 處）</h3>'+html:'')+(incomplete?'<p>部分傳記暫時無法搜尋，請稍後重新搜尋。</p>':'');
};
$('hits').addEventListener('click',e=>{const b=e.target.closest('.hit');if(!b||$('hits').hidden)return;const key=b.dataset.k,ix=+b.dataset.ix,entry=cachedIndexes.get(key)?.entries.find(item=>item[0]===ix);
 if(!entry)return;
 pendingHit={key,ix,text:entry[1],term:hq.value.trim()};location.hash=b.dataset.k});

const openPending=()=>{
  const book=getBook();
  if(!book||pendingHit?.key!==book.dataset.key)return false;
  const {ix,text,term}=pendingHit;pendingHit=null;
  const el=book.querySelectorAll(BLOCKS)[ix];
  if(!el||el.textContent!==text){
    $('routeMessage').textContent='搜尋結果與傳記版本不一致，請重新搜尋。';
    $('routeStatus').hidden=false;
    return true;
  }
  setTimeout(()=>{if(getBook()===book)openFind(term,el)},50);
  return true;
};
return {closeFind,openPending};
}
