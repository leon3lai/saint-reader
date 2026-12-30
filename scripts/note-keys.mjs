import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {BLOCKS} from './search-index.mjs';

export function noteKey(text){
 let hash=5381;
 text=text.trim();
 for(let i=0;i<text.length;i++)hash=(hash*33+text.charCodeAt(i))|0;
 return (hash>>>0).toString(36);
}
const rowsOf=book=>[...book.querySelectorAll(BLOCKS)].map(el=>({
 el,key:noteKey(el.textContent),legacy:el.dataset.noteKey||el.dataset.dominicNoteKey||null
}));
const blocks=html=>{
 const {document}=parseHTML(html);
 const book=document.querySelector('main.book');
 return {document,book,rows:rowsOf(book)};
};

export function preserveNoteKeys(before,after,mapping={}){
 if(!before)return after;
 const old=blocks(before),next=blocks(after);
 // Markdown adds a paragraph inside a simple quotation. Restore the old
 // wrapper before counting note targets, but never flatten multi-block quotes.
 const quotes=[...old.book.querySelectorAll('blockquote')];
 for(const quote of next.book.querySelectorAll('blockquote')){
   const p=quote.firstElementChild;
   if(p?.tagName!=='P'||p.attributes.length||quote.innerHTML.trim()!==p.outerHTML)continue;
   const matches=quotes.filter(q=>q.textContent.trim()===p.textContent.trim()||
     mapping[q.dataset.noteKey||q.dataset.dominicNoteKey||noteKey(q.textContent)]===noteKey(p.textContent));
   if(matches.length===1&&!matches[0].querySelector('p'))quote.replaceChildren(...p.childNodes);
 }
 const meta=[...old.book.querySelectorAll('.wrap > p.meta')];
 next.book.querySelectorAll('.wrap > p.meta').forEach((p,i)=>{
   const em=p.firstElementChild;
   if(em?.tagName==='EM'&&em.outerHTML===p.innerHTML&&em.innerHTML===meta[i]?.innerHTML)
     p.replaceChildren(...em.childNodes);
 });
 // Keep the published link labels and their note keys when the citations match.
 const oldRefs=[...old.book.querySelectorAll('ol.refs')],newRefs=[...next.book.querySelectorAll('ol.refs')];
 const sourceList=list=>[...list.children].map(item=>{
   const copy=item.cloneNode(true),links=[...copy.querySelectorAll('a')];
   const urls=links.map(link=>link.getAttribute('href'));
   links.forEach(link=>link.remove());
   return [copy.textContent.replace(/\s+/g,' ').trim(),urls];
 });
 if(oldRefs.length===newRefs.length&&oldRefs.every((list,i)=>JSON.stringify(sourceList(list))===JSON.stringify(sourceList(newRefs[i])))){
   oldRefs.forEach((list,i)=>newRefs[i].replaceWith(list.cloneNode(true)));
 }
 next.rows=rowsOf(next.book);
 for(const el of old.book.querySelectorAll('[id]')){
   assert.ok(next.document.getElementById(el.id),'既有章節或錨點消失 '+el.id);
 }
 const headings=new Map([...next.book.querySelectorAll('[data-nav]')].map(el=>[el.dataset.nav,el.textContent.trim()]));
 for(const el of old.book.querySelectorAll('[data-nav]'))
   assert.equal(headings.get(el.dataset.nav),el.textContent.trim(),'既有章節錨點改指其他標題 '+el.dataset.nav);
 const effective=row=>row.legacy||row.key;
 const reserved=new Set(old.rows.map(effective));
 const used=new Set();
 for(const [from,to] of Object.entries(mapping)){
   assert.match(from,/^[a-z0-9]+$/);assert.match(to,/^[a-z0-9]+$/);
   assert.equal(old.rows.filter(row=>effective(row)===from).length,1,'舊筆記鍵不唯一 '+from);
   assert.equal(next.rows.filter(row=>row.key===to).length,1,'新段落鍵不唯一 '+to);
   assert.ok(!used.has(to),'筆記目標重複 '+to);used.add(to);
 }
 const restored=new Set();
 for(const row of next.rows){
   const same=old.rows.filter(prior=>prior.key===row.key&&prior.el.textContent.trim()===row.el.textContent.trim());
   const explicit=Object.keys(mapping).find(from=>mapping[from]===row.key);
   assert.ok(!explicit||same.every(prior=>effective(prior)===explicit),'新段落已有別的筆記鍵 '+row.key);
   if(same.length>1)assert.ok(same.every(prior=>!prior.legacy),'同文段落的舊鍵不唯一 '+row.key);
   const key=explicit||same[0]?.legacy||row.key;
   assert.ok(!reserved.has(key)||explicit||same.length,'現有筆記鍵與新文字衝突 '+key);
   assert.ok(!restored.has(key)||!explicit&&same.length>0&&same.every(prior=>!prior.legacy),'筆記鍵對應重複 '+key);
   restored.add(key);
   if(key!==row.key){
     const prior=explicit?old.rows.find(r=>effective(r)===explicit):same[0];
     row.el.setAttribute(prior?.el.dataset.dominicNoteKey?'data-dominic-note-key':'data-note-key',key);
   }
 }
 for(const key of reserved)assert.ok(restored.has(key),'舊筆記鍵缺少人工對應 '+key);
 // linkedom inserts whitespace before SVG closing slashes.
 const icons=/<svg\b[\s\S]*?<\/svg>/g;
 const originals=new Map((before.match(icons)||[]).map(icon=>[icon.replace(/\s*\/>/g,' />'),icon]));
 return next.book.outerHTML.replace(icons,icon=>originals.get(icon)??icon)+'\n';
}
