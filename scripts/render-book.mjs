
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import MarkdownIt from 'markdown-it';
import {writeIndex} from './search-index.mjs';
import {execFileSync} from 'node:child_process';
const md=new MarkdownIt({html:false,linkify:true,typographer:false});
const esc=md.utils.escapeHtml;
export const validSlug=s=>typeof s==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
const norm=s=>s.replace(/\s+/gu,' ').trim();
const hash=s=>crypto.createHash('sha256').update(norm(s)).digest('hex');
const plain=t=>(t.children||[]).map(x=>['text','code_inline'].includes(x.type)?x.content:['softbreak','hardbreak'].includes(x.type)?' ':x.type==='image'?x.content:'').join('');
const inline=t=>md.renderer.renderInline(t.children||[],md.options,{});
const hText=g=>g.find(t=>t.type==='inline');
const groups=tokens=>{const out=[];for(let i=0;i<tokens.length;){const start=i++;let n=tokens[start].nesting;while(n>0&&i<tokens.length)n+=tokens[i++].nesting;out.push(tokens.slice(start,i));}return out};
const defaultIcon='<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 8v48M20 22h24" stroke="#B79A70" stroke-width="3" stroke-linecap="round"/><circle cx="32" cy="22" r="13" fill="none" stroke="#B79A70" stroke-width="1.4"/></svg>';
const listenIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/></svg>';
const emptyNav='<span class="bn none"></span><span class="bn none"></span>';
function safeIcon(icon){if(typeof icon!=='string'||!/^<svg\b/i.test(icon)||!/<\/svg>$/i.test(icon)||/<(?:script|foreignObject|iframe|image|use)\b|\son\w+\s*=|javascript:/i.test(icon))return defaultIcon;return icon}
const jsonForHtml=value=>JSON.stringify(value).replace(/</g,'\\u003c');
const divNav=(nav,which)=>'<nav class="booknav '+which+'" aria-label="切換聖人">'+nav+'</nav>';
export function bookNav(previous,next){return (previous?'<a class="bn prev" href="#'+previous.slug+'"><small>‹ 上一位聖人</small><b>'+esc(previous.name)+'</b></a>':'<span class="bn none"></span>')+(next?'<a class="bn next" href="#'+next.slug+'"><small>下一位聖人 ›</small><b>'+esc(next.name)+'</b></a>':'<span class="bn none"></span>')}
export function cardHtml(meta,minutes){
 const c=meta.card;if(!c||!Array.isArray(c.tags)||!c.tags.length||!c.description||!c.lifeAndFeast)throw new Error('書目卡片尚缺簡介、日期或分類');
 const metadata=[meta.name,meta.english,c.description,c.lifeAndFeast,...c.tags].join(' ');
 return '<a class="bookcard" href="#'+meta.slug+'" data-key="'+meta.slug+'" data-tags="'+esc(c.tags.join('|'))+'" data-meta="'+esc(metadata)+'"><span class="bicon">'+safeIcon(meta.coverSvg)+'</span><span class="btext"><b>'+esc(meta.name)+'</b><i>'+esc(meta.english)+'</i><span>'+esc(c.description)+'</span><small>'+esc(c.lifeAndFeast)+'</small><small>閱讀時間約 '+minutes+' 分鐘<em class="bprog"></em></small><span class="btags">'+c.tags.map(x=>'<em>'+esc(x)+'</em>').join('')+'</span></span></a>';
}
function table(g){
 const rows=[];let row=null,cell=null;for(const t of g){if(t.type==='tr_open')row=[];if(['th_open','td_open'].includes(t.type))cell={html:'',plain:''};if(t.type==='inline'&&cell){cell.html+=inline(t);cell.plain+=plain(t)}if(['th_close','td_close'].includes(t.type)){row.push(cell);cell=null}if(t.type==='tr_close'){rows.push(row);row=null}}
 if(!rows.length)return '';
 const [headers,...values]=rows;
 if(headers.length===2&&/^(項目|名稱|基本資料)$/.test(norm(headers[0].plain)))return '<dl class="facts">'+values.map(r=>'<dt>'+r[0].html+'</dt><dd>'+(r[1]?.html||'')+'</dd>').join('')+'</dl>\n';
 return '<div class="cards">'+values.map(r=>'<div class="card"><b>'+r[0].html+'</b>'+r.slice(1).map((c,i)=>'<p><span>'+esc(headers[i+1]?.plain||'')+'</span>'+c.html+'</p>').join('')+'</div>').join('')+'</div>\n';
}
function previousSubheadings(html,slug){
 const known=new Map();
 let highest=0;
 for(const [,chapter,section] of html.matchAll(/<section id="([^"]+)">([\s\S]*?)<\/section>/g)){
  for(const [,id,label] of section.matchAll(/<h3\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/h3>/g)){
   if(!id.startsWith(slug+'-s')||!/^\d+$/.test(id.slice(slug.length+2)))continue;
   const title=norm(md.utils.unescapeAll(label.replace(/<[^>]+>/g,'')));
   known.set(chapter+'\n'+title,id);
   highest=Math.max(highest,+id.slice(slug.length+2));
  }
 }
 return {known,highest};
}
export function renderBook(source,meta,previousHtml=''){
 if(!validSlug(meta.slug)||!meta.name||!meta.english||!Array.isArray(meta.coverLines)||!meta.coverLines.length)throw new Error('缺少 slug、中文名、英文名或 coverLines');
 if(!source.trimStart().startsWith('# '))throw new Error('定稿需以一級標題開頭');
 const all=md.parse(source,{}), chapters=[], warnings=[], seenOverrides=new Set();
 const {known,highest}=previousSubheadings(previousHtml,meta.slug), used=new Set();
 let body='',chapter=null,subIndex=highest,preludeParas=0,first=true;
 const text=source.split(/^## (?:史料補充|資料來源|主要參考資料|參考資料)\s*$/m,1)[0];
 const counted=text.split('\n').filter(line=>!line.startsWith('# ')&&!/^\|\s*(項目|名稱|基本資料)\s*\|/.test(line)).join('\n');
 const words=(counted.match(/\p{Script=Han}/gu)||[]).length;
 const minutes=Math.max(1,Math.round(words/450));
 const sayAttr=display=>{const k=hash(display),override=meta.sayOverrides?.[k];if(!override)return '';seenOverrides.add(k);return ' data-say="'+esc(override)+'"'};
 const renderBlock=g=>{
  if(g[0].type==='table_open')return table(g);
  for(let i=0;i<g.length-1;i++){
   const t=g[i],next=g[i+1];
   if(t.type==='paragraph_open'&&next.type==='inline'){
    const p=plain(next);
    if(!chapter&&preludeParas<2&&next.children?.[0]?.type==='em_open'&&next.children.at(-1)?.type==='em_close'){t.attrSet('class','meta');preludeParas++}
    if(next.children?.length===3&&next.children[0].type==='strong_open'&&next.children[2].type==='strong_close'){
     if(/^(《思高聖經》|希臘文原文|希伯來文原文|拉丁拼音|中文近似發音|原文直譯|重要詞語|經文意義|思高譯文)$/.test(p))t.attrSet('class','label');
    }
    const k=hash(p),override=meta.sayOverrides?.[k];
    if(override){t.attrSet('data-say',override);seenOverrides.add(k)}
   }
   if(t.type==='ordered_list_open'&&chapter&&/主要參考資料|參考資料/.test(chapter.title))t.attrSet('class','refs');
  }
  return md.renderer.render(g,md.options,{});
 };
 for(const g of groups(all)){
  if(g[0].type==='heading_open'){
   const level=Number(g[0].tag.slice(1)), token=hText(g), title=plain(token);
   if(level===1&&first){if(!title.includes(meta.name))throw new Error('定稿標題與聖人不符');first=false;continue}
   if(level===2){
    if(chapter)body+='</section>\n';
    const id=meta.slug+'-c'+(chapters.length+1);
    chapter={id,title,subs:[]};chapters.push(chapter);
    body+='<section id="'+id+'"><h2 data-nav="'+id+'"'+sayAttr(title)+'>'+inline(token)+'</h2>\n';
   }else if(level===3&&chapter){
    const existing=known.get(chapter.id+'\n'+norm(title));
    const id=existing&&!used.has(existing)?existing:meta.slug+'-s'+(++subIndex);
    used.add(id);chapter.subs.push({id,title});
    body+='<h3 id="'+id+'" data-nav="'+id+'"'+sayAttr(title)+'>'+inline(token)+'</h3>\n';
   }else body+=renderBlock(g);
  }else body+=renderBlock(g);
 }
 if(chapter)body+='</section>\n';
 if(!chapters.length)throw new Error('沒有二級章節');
 const required=chapters.filter(c=>!/(史料補充|主要參考資料|參考資料)/.test(c.title));
 const recap=meta.recap||{};
 for(const ch of required)if(typeof recap[ch.id]!=='string'||!recap[ch.id].trim())warnings.push('缺少前情提要 '+ch.id+' '+ch.title);
 for(const k of Object.keys(recap))if(!required.some(c=>c.id===k))warnings.push('過期前情提要 '+k);
 for(const k of Object.keys(meta.sayOverrides||{}))if(!seenOverrides.has(k))warnings.push('朗讀替代文字未對應目前段落：'+k.slice(0,12));
 const toc='<details class="toc" open><summary>目錄</summary><ol>'+chapters.map(c=>'<li><a href="#" data-to="'+c.id+'">'+esc(c.title)+'</a></li>').join('')+'</ol></details>';
 const navtpl='<template class="navtpl">'+chapters.map(c=>'<li class="ch'+(c.subs.length?' has':'')+'" data-ch="'+c.id+'"><a href="#" data-to="'+c.id+'" data-chap="1">'+esc(c.title)+'</a>'+(c.subs.length?'<div class="subw"><ol class="subs">'+c.subs.map(s=>'<li><a href="#" data-to="'+s.id+'">'+esc(s.title)+'</a></li>').join('')+'</ol></div>':'')+'</li>').join('')+'</template>';
 const cover='<div class="cover"><p class="series">聖人傳記系列</p>'+safeIcon(meta.coverSvg)+'<h1>'+esc(meta.name)+'</h1><p class="en">'+esc(meta.english)+'</p><div class="rule"></div><p class="sub">'+meta.coverLines.map(esc).join('<br>')+'</p><p class="time">全文約 '+words.toLocaleString('en-US')+' 字・閱讀時間約 '+minutes+' 分鐘</p><button class="startlisten" data-listen="1">'+listenIcon+'從頭開始聆聽</button></div>';
 const nav=meta.navHtml||emptyNav;
 if(/<script|\son\w+\s*=|javascript:/i.test(nav))throw new Error('不安全的導覽內容');
 const html='<main class="book" id="book-'+meta.slug+'" data-key="'+meta.slug+'" data-name="'+esc(meta.name)+'" data-min="'+minutes+'" hidden>\n'+cover+'\n<div class="wrap">\n'+divNav(nav,'top')+'\n'+toc+'\n'+body+'<p class="end">— 全文完 —</p>\n'+divNav(nav,'bottom')+'\n<p class="end"><a href="#" data-home="1">回到聖人傳記書目</a></p>\n</div>\n'+navtpl+'\n<script type="application/json" class="recapdata">'+jsonForHtml(recap)+'</script>\n</main>\n';
 return {html,minutes,words,chapters,warnings};
}
export const redirect=(slug,name)=>'<!DOCTYPE html>\n<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>'+esc(name)+'｜聖人傳記</title><meta http-equiv="refresh" content="0;url=../?b='+slug+'"><link rel="canonical" href="../?b='+slug+'"></head><body><p><a href="../?b='+slug+'">開啟'+esc(name)+'</a></p><script>location.replace("../?b='+slug+'"+location.hash)</script></body></html>\n';
export function publishLocal(root,meta,result){
 if(result.warnings.length)throw new Error('校對未完成，不能寫入正式候選檔：'+result.warnings.join('; '));
 const catalogFile=path.join(root,'catalog.json'),catalog=JSON.parse(fs.readFileSync(catalogFile,'utf8'));
 const old=catalog.books.find(b=>b.slug===meta.slug);
 const listed=old?.listed===true; // new books are NEVER put on the shelf by rendering
 const listedRows=catalog.books.filter(b=>b.listed),at=listedRows.findIndex(b=>b.slug===meta.slug);
 const selected={...meta,listed,navHtml:listed?bookNav(listedRows[at-1],listedRows[at+1]):emptyNav};
 const content={...result,html:result.html.replace(/(<nav class="booknav (?:top|bottom)" aria-label="切換聖人">)[\s\S]*?(<\/nav>)/g,'$1'+selected.navHtml+'$2')};
 const e={slug:selected.slug,name:selected.name,english:selected.english,minutes:content.minutes,listed,fragment:'books/'+selected.slug+'.html',cardHtml:listed?cardHtml(selected,content.minutes):''};
 fs.mkdirSync(path.join(root,'books'),{recursive:true});fs.mkdirSync(path.join(root,selected.slug),{recursive:true});
 fs.writeFileSync(path.join(root,e.fragment),content.html);
 fs.writeFileSync(path.join(root,'books',selected.slug+'.meta.json'),JSON.stringify(selected,null,2)+'\n');
 if(!old)fs.writeFileSync(path.join(root,selected.slug,'index.html'),redirect(selected.slug,selected.name));
 if(old)catalog.books[catalog.books.indexOf(old)]=e;else catalog.books.push(e);
 fs.writeFileSync(catalogFile,JSON.stringify(catalog,null,2)+'\n');
 writeIndex(root,selected.slug);
 if(fs.existsSync(path.join(root,'scripts','offline-manifest.mjs')))execFileSync(process.execPath,[path.join(root,'scripts','offline-manifest.mjs')]);

}
function main(){
 const argv=process.argv.slice(2),take=n=>argv[argv.indexOf(n)+1];
 if(!argv.includes('--source')||!argv.includes('--meta'))throw new Error('用法：npm run render -- --source <經確認的 Markdown> --meta <metadata.json> [--write]');
 const root=path.resolve(import.meta.dirname,'..'),source=fs.readFileSync(path.resolve(take('--source')),'utf8'),meta=JSON.parse(fs.readFileSync(path.resolve(take('--meta')),'utf8'));
 if(!validSlug(meta.slug))throw new Error('無效的書本 slug');
 const prior=path.join(root,'books',meta.slug+'.html');
 const result=renderBook(source,meta,fs.existsSync(prior)?fs.readFileSync(prior,'utf8'):'');
 if(argv.includes('--write'))publishLocal(root,meta,result);
 else{const dest=path.join(root,'build-preview',meta.slug+'.html');fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,result.html)}
 console.log(JSON.stringify({slug:meta.slug,words:result.words,minutes:result.minutes,chapters:result.chapters.length,warnings:result.warnings,mode:argv.includes('--write')?'local candidate files only':'preview only'},null,2));
 if(result.warnings.length)process.exitCode=2;
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(import.meta.filename))main();
