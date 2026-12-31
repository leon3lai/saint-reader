import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {validSlug,bookNav} from './render-book.mjs';
const visibleMinutes=/閱讀時間約\s*(\d+)\s*分鐘/;

export function validate(root){
 const catalog=JSON.parse(fs.readFileSync(path.join(root,'catalog.json'),'utf8'));
 const index=fs.readFileSync(path.join(root,'index.html'),'utf8');
 assert.equal(catalog.version,1);assert.ok(catalog.books.length);
 assert.ok(!/<main\s+class="book"/.test(index),'index must not contain biography bodies');
 assert.ok(index.includes('assets/reader.js')&&index.includes('assets/reader.css'));
 const seen=new Set(),warnings=[];
 for(const b of catalog.books){
  assert.ok(validSlug(b.slug)&&!seen.has(b.slug),b.slug);seen.add(b.slug);
  assert.equal(b.fragment,'books/'+b.slug+'.html');assert.equal(!!b.cardHtml,!!b.listed);
  const f=fs.readFileSync(path.join(root,b.fragment),'utf8'),meta=JSON.parse(fs.readFileSync(path.join(root,'books',b.slug+'.meta.json'),'utf8'));
  assert.equal(meta.slug,b.slug);assert.equal(meta.listed,b.listed);
  assert.ok(f.startsWith('<main class="book" id="book-'+b.slug+'"'),b.slug);
  assert.ok(f.trimEnd().endsWith('</main>'),b.slug);
  assert.equal((f.match(/<main class="book"/g)||[]).length,1,b.slug);
  assert.ok(Number.isSafeInteger(b.minutes)&&b.minutes>0,'invalid catalog minutes for '+b.slug);
  const storedMinutes=Number(f.match(/^<main\b[^>]*\bdata-min="(\d+)"/)?.[1]);
  const cover=f.match(/<p class="time">([^<]*)<\/p>/)?.[1];
  assert.equal(storedMinutes,b.minutes,'cover data-min differs from catalog for '+b.slug);
  assert.equal(Number(cover?.match(visibleMinutes)?.[1]),b.minutes,'cover reading minutes differ from catalog for '+b.slug);
  if(b.listed){
   const label=b.cardHtml.match(/<small>([^<]*閱讀時間約[^<]*)<em class="bprog">/)?.[1];
   assert.equal(Number(label?.match(visibleMinutes)?.[1]),b.minutes,'shelf card reading minutes differ from catalog for '+b.slug);
  }
  const idList=[...f.matchAll(/(?:^|\s)id="([^"]+)"/g)].map(m=>m[1]);
  const ids=new Set(idList);assert.equal(ids.size,idList.length,'duplicate ID in '+b.slug);
  const links=[...f.matchAll(/\bdata-to="([^"]+)"/g)].map(m=>m[1]);
  for(const id of links)assert.ok(ids.has(id),'broken TOC '+b.slug+' '+id);
  assert.ok(/<template class="navtpl">[\s\S]*?<\/template>/.test(f),'missing navtpl '+b.slug);
  const recap=f.match(/<script type="application\/json" class="recapdata">([\s\S]*?)<\/script>/);
  assert.ok(recap,'missing recap '+b.slug);const data=JSON.parse(recap[1]);
  for(const k of Object.keys(data))assert.ok(ids.has(k),'orphan recap '+k);
  if(!Object.keys(data).length)warnings.push('既有前情提要尚空：'+b.slug+'（原貌保留，另行補寫）');
  const redirect=fs.readFileSync(path.join(root,b.slug,'index.html'),'utf8');
  if(fs.existsSync(path.join(root,b.slug,'offline-manifest.js'))){
   assert.ok(redirect.includes('assets/reader.js')&&redirect.includes('/'+b.slug+'/'),'單篇預覽入口 '+b.slug);
   const soloCatalog=JSON.parse(fs.readFileSync(path.join(root,b.slug,'catalog.json'),'utf8'));
   assert.deepEqual(soloCatalog.books,[{...b,listed:false,cardHtml:''}],'獨立入口書目 '+b.slug);
   const solo=fs.readFileSync(path.join(root,b.slug,b.fragment),'utf8');
   // A retained standalone entry has no adjacent books. Only its navigation differs.
   if(b.listed){
    const listed=catalog.books.filter(row=>row.listed),i=listed.indexOf(b);
    assert.equal(meta.navHtml,bookNav(listed[i-1],listed[i+1]));
    assert.equal(f.split(meta.navHtml).length,3);
   }
   assert.equal(solo,b.listed?f.replaceAll(meta.navHtml,()=>bookNav()):f,'獨立入口正文 '+b.slug);
  }else{
   assert.ok(redirect.includes('../?b='+b.slug),'old direct URL '+b.slug);
   assert.match(redirect,/location\.replace\([^\n]+\+location\.hash\)/,'chapter hash redirect '+b.slug);
  }
 }
 return {books:catalog.books.length,listed:catalog.books.filter(b=>b.listed).length,indexChars:index.length,warnings};
}

if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(import.meta.filename)){
 const root=path.resolve(import.meta.dirname,'..');
 console.log(JSON.stringify(validate(root),null,2));
}
