import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {parseArgs} from 'node:util';
import {spawnSync} from 'node:child_process';
import {renderBook,publishLocal,validSlug} from './render-book.mjs';
import {hash,shellFiles,syncManifests} from './offline-manifest.mjs';
import {preserveNoteKeys} from './note-keys.mjs';
import {plainDirectory} from './local-path.mjs';
import {parseHTML} from 'linkedom';
import {esc} from '../assets/reader-search.js';

const releases=['assets/search-manifest.js','offline-manifest.js'];
const soloFiles=[...shellFiles,...releases,'sw.js'];
const read=(root,file)=>fs.readFileSync(path.join(root,file));
const json=(root,file)=>JSON.parse(read(root,file));
const save=(root,file,bytes)=>{
 const dest=path.join(root,file);
 fs.mkdirSync(path.dirname(dest),{recursive:true});
 fs.writeFileSync(dest,bytes);
};
const replace=(text,from,to)=>{
 assert.equal(text.split(from).length,2,'共用介面樣板已變更 '+from.slice(0,80));
 return text.replace(from,()=>to);
};
const exists= file => Boolean(fs.lstatSync(file,{throwIfNoEntry:false}));
const publicPath=(root,file)=>{
 let current=root;
 for(const part of file.split('/')){
   assert.ok(part&&part!=='.'&&part!=='..','路徑超出範圍');
   current=path.join(current,part);
   if(exists(current))assert.ok(!fs.lstatSync(current).isSymbolicLink(),'不處理符號連結 '+file);
 }
 return current;
};
// Git for Windows may materialize text templates with CRLF. Publish the same
// bytes and checksums as the LF source that Git stores and Pages serves.
const template=(root,file)=>read(root,file).toString().replace(/\r\n/g,'\n');

export function buildSolo(root,entry){
 const {slug,fragment,name}=entry,solo=path.join(root,slug);
 for(const file of [...shellFiles.filter(file=>file!=='catalog.json'),fragment,'search/'+slug+'.json','sw.js'])
   save(solo,file,template(root,file));
 let html=template(root,'index.html');
 html=replace(html,'<title>聖人傳記</title>','<title>'+esc(name)+'｜聖人傳記</title>\n'+
   '<meta name="robots" content="noindex">\n<link rel="canonical" href="https://leon3lai.github.io/saint-reader/'+slug+'/">');
 html=html.replace(/^<meta name="claude:search"[^>]*>\n/m,'');
 const preloads=['reader.js','reader-offline.js','reader-search.js']
   .map(file=>'<link rel="modulepreload" href="assets/'+file+'">').join('\n');
 html=replace(html,'</head>',preloads+'\n</head>');
 save(solo,'index.html',html);
 save(solo,'catalog.json',JSON.stringify({version:1,books:[entry]},null,2)+'\n');
 let app=template(root,'assets/reader.js');
 app=replace(app,"const requested=new URLSearchParams(location.search).get('b');","const requested="+JSON.stringify(slug)+";");
 app=replace(app,"const get=k=>{try{return localStorage.getItem('preview-'+k)}catch(e){return null}};\nconst put=(k,v)=>{try{localStorage.setItem('preview-'+k,v)}catch(e){}};",
  "const storageKey=k=>['marks-','listen-','pos-'].some(prefix=>k===prefix+"+JSON.stringify(slug)+")?'preview-'+k:"+JSON.stringify(slug==='dominic-silos'?'dominic-reader-':'single-reader-'+slug+'-')+"+k;\n"+
  "const get=k=>{try{return localStorage.getItem(storageKey(k))}catch(e){return null}};\n"+
  "const put=(k,v)=>{try{localStorage.setItem(storageKey(k),v)}catch(e){}};");
 save(solo,'assets/reader.js',app);
 save(solo,'assets/reader.css',template(root,'assets/reader.css')+
  '\n#home,#homeMain{display:none}\n#routeStatus{margin-top:calc(52px + 1em)}\n.wrap .speaking.hl{outline:2px solid var(--goldt);outline-offset:2px}\n');
 syncManifests(solo,{solo:true});
}

function standalonePackage({root,stage,slug,files,approvedHash,packageDir,write,diff}){
 let destination;
 if(packageDir){
   const absolute=path.resolve(packageDir);
   destination=path.join(plainDirectory(path.dirname(absolute)),path.basename(absolute));
   const relative=path.relative(plainDirectory(root),destination);
   assert.ok(path.isAbsolute(relative)||relative==='..'||relative.startsWith('..'+path.sep),'單篇包必須輸出到 checkout 之外');
   assert.ok(!exists(destination),'單篇包輸出路徑已存在');
 }
 assert.ok(!write||destination,'寫入單篇包必須指定 --package-dir');
 const changes=files.map(file=>({file,previous:null,sha256:hash(read(stage,file))}));
 if(diff)for(const {file} of changes)showDiff(root,stage,file,null);
 if(write){
   fs.mkdirSync(destination);
   try{
     for(const {file} of changes)save(destination,file,read(stage,file));
     save(destination,'SHA256SUMS',changes.map(({file,sha256})=>sha256+'  '+file+'\n').join(''));
   }catch(error){
     fs.rmSync(destination,{recursive:true,force:true});
     throw error;
   }
 }
 return {slug,mode:write?'standalone-written':'standalone-dry-run',approvedHash,checksums:'SHA256SUMS',changes};
}

function showDiff(root,stage,file,previous){
 const result=spawnSync('git',['diff','--no-index','--',previous?path.join(root,file):'/dev/null',path.join(stage,file)],{encoding:'utf8',maxBuffer:8e6});
 if(result.error||result.status!==1)throw result.error||new Error(result.stderr);
 process.stderr.write(result.stdout);
}

export function publishOne({root,slug,source,approvedHash,mapping={},newPreview=false,metadata,standaloneOnly=false,packageDir,write=false,diff=false}){
 assert.ok(validSlug(slug)&&slug!=='preview','無效或保留 slug');
 assert.match(approvedHash,/^[a-f0-9]{64}$/,'必須提供核准稿 SHA-256');
 assert.equal(hash(source),approvedHash,'原稿與核准 SHA-256 不符');
 const catalog=json(root,'catalog.json');
 const entry=catalog.books.find(book=>book.slug===slug);
 assert.ok(standaloneOnly||!packageDir,'--package-dir 僅用於 --standalone-only');
 assert.ok(!standaloneOnly||!entry?.listed,'正式書目不得輸出為隔離單篇包');
 const fragment='books/'+slug+'.html',index='search/'+slug+'.json',metaFile='books/'+slug+'.meta.json';
 assert.ok(mapping&&typeof mapping==='object'&&!Array.isArray(mapping),'筆記對應必須是 JSON 物件');
 let meta,before='';
 if(newPreview){
   assert.ok(!entry,'首次預覽的 slug 已登錄；請改用一般更新');
   for(const file of [slug,fragment,index,metaFile])
     assert.ok(!exists(publicPath(root,file)),'首次預覽的路徑已存在 '+file);
   assert.ok(!Object.keys(mapping).length,'首次預覽沒有舊筆記可對應');
   assert.ok(metadata&&typeof metadata==='object'&&!Array.isArray(metadata),'首次預覽需提供 metadata');
   const {slug:metaSlug,listed,name,english,coverLines,recap}=metadata;
   assert.deepEqual([metaSlug,listed],[slug,false],'首次預覽 metadata 必須符合 slug 且 listed=false');
   assert.ok([name,english].every(value=>typeof value==='string'&&value.trim()),'必須指定中文及英文書名');
   assert.ok(Array.isArray(coverLines)&&coverLines.length&&coverLines.every(line=>typeof line==='string'&&line.trim()),'必須指定封面行');
   assert.ok(Object.keys(metadata).every(key=>['slug','listed','name','english','coverLines','recap'].includes(key)),'首次預覽 metadata 含不支援欄位');
   const chapterKey=new RegExp('^'+slug+'-c[1-9][0-9]*$');
   assert.ok(recap&&typeof recap==='object'&&!Array.isArray(recap)&&Object.entries(recap).every(([key,value])=>
     chapterKey.test(key)&&typeof value==='string'&&value.trim()),'章節提要須使用此單書的章節 ID');
   meta={slug,listed:false,name,english,coverLines,recap};
 }else{
   assert.equal(metadata,undefined,'--meta 僅用於首次預覽');
   assert.ok(entry,'需先備妥該 slug 的公開書目資料與 metadata');
   meta=json(root,metaFile);
   assert.deepEqual([meta.slug,meta.name,meta.english,meta.listed],[slug,entry.name,entry.english,entry.listed],'書名或正式書目身分不符');
   before=read(root,fragment).toString();
 }
 const result=renderBook(source.toString('utf8'),meta,before);
 result.html=entry?preserveNoteKeys(before,result.html,mapping):parseHTML(result.html).document.querySelector('main.book').outerHTML+'\n';
 const common=['catalog.json',fragment,index,metaFile,...releases];
 const solo=entry?.listed?[]:[...soloFiles,fragment,index].map(file=>slug+'/'+file);
 const allowed=new Set([...common,...solo]);
 const stage=fs.mkdtempSync(path.join(os.tmpdir(),'saint-publish-'));
 try{
   const inputs=new Set([...shellFiles,'sw.js','preview/index.html']);
   if(entry)inputs.add(metaFile);
   for(const book of standaloneOnly?[]:catalog.books){
     assert.ok(validSlug(book.slug)&&book.fragment==='books/'+book.slug+'.html','書目路徑無效');
     for(const file of [book.fragment,'search/'+book.slug+'.json',book.slug+'/index.html'])inputs.add(file);
     const shell=book.slug+'/offline-manifest.js';
     if(fs.existsSync(publicPath(root,shell)))inputs.add(shell);
   }
   for(const file of inputs)save(stage,file,fs.readFileSync(publicPath(root,file)));
   publishLocal(stage,meta,result);
   const rendered=json(stage,'catalog.json').books.find(book=>book.slug===slug);
   const next=entry?{...entry,minutes:rendered.minutes,cardHtml:entry.cardHtml.replace(/(閱讀時間約\s*)\d+(\s*分鐘)/,(_,a,b)=>a+rendered.minutes+b)}:rendered;
   const output={...catalog,books:entry?catalog.books.map(book=>book.slug===slug?next:book):[...catalog.books,next]};
   save(stage,'catalog.json',JSON.stringify(output,null,2)+'\n');
   if(!next.listed)buildSolo(stage,next);
   if(standaloneOnly){
     const plan=standalonePackage({root,stage,slug,files:solo,approvedHash,packageDir,write,diff});
     return {...plan,words:result.words,minutes:result.minutes};
   }
   syncManifests(stage);
   for(const file of inputs)if(!allowed.has(file))
     assert.equal(hash(read(stage,file)),hash(read(root,file)),'超出指定單書範圍 '+file);
   const changes=[];
   for(const file of allowed){
     const dest=publicPath(root,file),nextBytes=read(stage,file);
     const previous=fs.existsSync(dest)?hash(fs.readFileSync(dest)):null,sha256=hash(nextBytes);
     if(previous!==sha256){
       if(previous!==null)assert.equal(fs.lstatSync(dest).nlink,1,'不覆寫硬連結 '+file);
       changes.push({file,previous,sha256});
     }
   }
   if(diff)for(const {file,previous} of changes)showDiff(root,stage,file,previous);
   if(write)for(const {file} of changes)save(root,file,read(stage,file));
   return {slug,mode:write?'write-local':'dry-run',words:result.words,minutes:result.minutes,changes};
 }finally{fs.rmSync(stage,{recursive:true,force:true})}
}

if(process.argv[1]&&path.relative(import.meta.filename,process.argv[1])===''){
 const {values}=parseArgs({options:{
   slug:{type:'string'},source:{type:'string'},'approved-sha256':{type:'string'},
   'note-map':{type:'string'},'new-preview':{type:'boolean'},meta:{type:'string'},'standalone-only':{type:'boolean'},'package-dir':{type:'string'},write:{type:'boolean'},diff:{type:'boolean'}
 }});
 assert.ok(values.slug&&values.source&&values['approved-sha256'],'需指定 --slug、--source、--approved-sha256');
 console.log(JSON.stringify(publishOne({
   root:path.resolve(import.meta.dirname,'..'),slug:values.slug,source:fs.readFileSync(values.source),
   approvedHash:values['approved-sha256'],newPreview:values['new-preview'],
   standaloneOnly:values['standalone-only'],packageDir:values['package-dir'],
   metadata:values.meta?JSON.parse(fs.readFileSync(values.meta)):undefined,mapping:values['note-map']?JSON.parse(fs.readFileSync(values['note-map'])):{},write:values.write,diff:values.diff
 }),null,2));
}
