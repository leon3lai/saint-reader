import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {renderBook,publishLocal,bookNav} from '../scripts/render-book.mjs';
import {hash,shellFiles,syncManifests} from '../scripts/offline-manifest.mjs';
import {noteKey,preserveNoteKeys} from '../scripts/note-keys.mjs';
import {publishOne} from '../scripts/publish-one.mjs';

const source=text=>'# 示例傳記\n\n## 生平\n\n'+text+'\n';
const metadata=slug=>({slug,name:'示例傳記',english:'Example',coverLines:['修士'],recap:{[slug+'-c1']:'保留前情提要'},listed:false});
const repo=path.resolve(import.meta.dirname,'..');
const makeFixture=t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'saint-publish-test-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const file of [...shellFiles.filter(file=>file!=='catalog.json'),'sw.js','preview/index.html']){
   const dest=path.join(root,file);fs.mkdirSync(path.dirname(dest),{recursive:true});
   fs.copyFileSync(path.join(repo,file),dest);
 }
 fs.writeFileSync(path.join(root,'catalog.json'),JSON.stringify({version:1,books:[]},null,2)+'\n');
 for(const slug of ['sample','other']){
   const meta=metadata(slug);
   publishLocal(root,meta,renderBook(source('從前住在修院。'),meta));
 }
 syncManifests(root);
 return root;
};

test('single-book dry run, legacy notes and preview manifest are repeatable',t=>{
 const root=makeFixture(t),slug='sample',sourceBytes=Buffer.from(source('後來住在修院。'));
 const approvedHash=hash(sourceBytes),mapping={[noteKey('從前住在修院。')]:noteKey('後來住在修院。')};
 const target=path.join(root,'books/sample.html'),other=path.join(root,'books/other.html');
 const unchanged=fs.readFileSync(other,'utf8'),before=fs.readFileSync(target,'utf8');
 const args={root,slug,source:sourceBytes,approvedHash,mapping};
 assert.throws(()=>publishOne({...args,approvedHash:'0'.repeat(64),write:true}),/原稿與核准/);
 assert.throws(()=>publishOne({...args,mapping:{},write:true}),/缺少人工對應/);
 const alias=path.join(root,'shared-copy.html');
 fs.linkSync(target,alias);
 assert.throws(()=>publishOne({...args,write:true}),/硬連結/);
 assert.equal(fs.readFileSync(alias,'utf8'),before);
 fs.unlinkSync(alias);
 const preview=publishOne(args);
 assert.equal(fs.readFileSync(target,'utf8'),before);
 assert.ok(preview.changes.some(x=>x.file==='sample/offline-manifest.js'));
 assert.ok(preview.changes.every(x=>!x.file.includes('other')));
 const packageParent=fs.mkdtempSync(path.join(os.tmpdir(),'saint-solo-package-'));
 t.after(()=>fs.rmSync(packageParent,{recursive:true,force:true}));
 const packageDir=path.join(packageParent,'out');
 const soloArgs={...args,standaloneOnly:true,packageDir};
 const plan=publishOne(soloArgs);
 assert.ok(!fs.existsSync(packageDir));
 assert.ok(plan.changes.every(change=>change.file.startsWith(slug+'/')));
 assert.deepEqual(publishOne({...soloArgs,write:true}).changes,plan.changes);
 assert.equal(fs.readFileSync(target,'utf8'),before);
 assert.match(fs.readFileSync(path.join(packageDir,'sample/books/sample.html'),'utf8'),
   new RegExp('data-note-key="'+noteKey('從前住在修院。')+'"'));
 for(const {file,sha256} of plan.changes)assert.equal(hash(fs.readFileSync(path.join(packageDir,file))),sha256);
 assert.equal(fs.readFileSync(path.join(packageDir,'SHA256SUMS'),'utf8'),
   plan.changes.map(({file,sha256})=>sha256+'  '+file+'\n').join(''));
 assert.throws(()=>publishOne({...soloArgs,write:true}),/輸出路徑已存在/);
 assert.throws(()=>publishOne({...soloArgs,packageDir:path.join(root,'output'),write:true}),/checkout 之外/);
 const applied=publishOne({...args,write:true});
 assert.deepEqual(applied.changes,preview.changes);
 assert.match(fs.readFileSync(target,'utf8'),new RegExp('data-note-key="'+noteKey('從前住在修院。')+'"'));
 assert.equal(fs.readFileSync(path.join(root,'sample/books/sample.html'),'utf8'),fs.readFileSync(target,'utf8'));
 assert.equal(fs.readFileSync(other,'utf8'),unchanged);
 syncManifests(root,{check:true});
 syncManifests(path.join(root,'sample'),{solo:true,check:true});
 assert.deepEqual(publishOne({...args,mapping:{}}).changes,[]);
});

test('ambiguous prior key and conflicting replacements stop',()=>{
 const meta=metadata('sample');
 const old=renderBook(source('一段舊文。\n\n一段舊文。'),meta).html;
 const next=renderBook(source('一段新文。'),meta).html;
 assert.throws(()=>preserveNoteKeys(old,next,{[noteKey('一段舊文。')]:noteKey('一段新文。')}),/舊筆記鍵不唯一/);
});

test('published shelf membership and unrelated cards survive a listed-book update',t=>{
 const root=makeFixture(t),catalogPath=path.join(root,'catalog.json'),metaPath=path.join(root,'books/sample.meta.json');
 const catalog=JSON.parse(fs.readFileSync(catalogPath));
 const item=catalog.books[0];item.listed=true;
 item.cardHtml='<a class="bookcard">閱讀時間約 1 分鐘</a>';
 fs.writeFileSync(catalogPath,JSON.stringify(catalog,null,2)+'\n');
 const meta=JSON.parse(fs.readFileSync(metaPath));meta.listed=true;meta.card={tags:['修士'],description:'說明',lifeAndFeast:'紀念'};
 meta.navHtml=bookNav(null,null);fs.writeFileSync(metaPath,JSON.stringify(meta,null,2)+'\n');
 const input=Buffer.from(source('從前住在修院。'));
 assert.throws(()=>publishOne({root,slug:'sample',source:input,approvedHash:hash(input),standaloneOnly:true}),/正式書目/);
 publishOne({root,slug:'sample',source:input,approvedHash:hash(input),write:true});
 assert.deepEqual(JSON.parse(fs.readFileSync(catalogPath)),catalog);
 assert.match(fs.readFileSync(path.join(root,'sample/index.html'),'utf8'),/location.replace/);
});

test('first preview is unlisted, isolated and rejects existing paths',t=>{
 const root=makeFixture(t),slug='new-preview',input=Buffer.from(source('這是合成段落。'));
 const meta=metadata(slug);
 const args={root,slug,source:input,approvedHash:hash(input),newPreview:true,metadata:meta};
 const catalogPath=path.join(root,'catalog.json'),catalog=fs.readFileSync(catalogPath,'utf8');
 const old=fs.readFileSync(path.join(root,'books/sample.html'),'utf8');
 assert.throws(()=>publishOne({...args,approvedHash:'0'.repeat(64)}),/原稿與核准/);
 assert.throws(()=>publishOne({...args,metadata:{...meta,listed:true}}),/listed=false/);
 assert.throws(()=>publishOne({...args,metadata:{...meta,slug:'different'}}),/符合 slug/);
 assert.throws(()=>publishOne({...args,metadata:{...meta,name:'不同書名'}}),/定稿標題/);
 const orphan=path.join(root,'search',slug+'.json');
 try{fs.symlinkSync('missing.json',orphan,'file')}
 catch(error){
   if(process.platform!=='win32'||!['EPERM','EACCES'].includes(error.code))throw error;
   t.diagnostic('懸空檔案 symlink 未測：runner 權限不足。此處改驗證真實 junction 遭拒絕。');
   fs.symlinkSync(root,orphan,'junction');
 }
 assert.throws(()=>publishOne(args),/符號連結/);
 fs.unlinkSync(orphan);
 const standalone=publishOne({...args,standaloneOnly:true});
 assert.ok(standalone.changes.some(change=>change.file===slug+'/index.html'));
 assert.ok(standalone.changes.every(change=>change.file.startsWith(slug+'/')));
 const planned=publishOne(args);
 assert.equal(fs.readFileSync(catalogPath,'utf8'),catalog);
 assert.ok(!fs.existsSync(path.join(root,slug)));
 assert.ok(!fs.existsSync(path.join(root,'books',slug+'.html')));
 assert.deepEqual(publishOne({...args,write:true}).changes,planned.changes);
 const actual=JSON.parse(fs.readFileSync(catalogPath)).books;
 assert.deepEqual(actual.slice(0,-1),JSON.parse(catalog).books);
 assert.equal(actual.at(-1).listed,false);
 assert.equal(actual.at(-1).cardHtml,'');
 for(const file of ['index.html','assets/reader.js','books/'+slug+'.html']){
   const contents=fs.readFileSync(path.join(root,slug,file),'utf8');
   if(file==='index.html'){
     assert.ok(contents.includes('/saint-reader/'+slug+'/'));
     for(const asset of ['reader.js','reader-offline.js','reader-search.js'])
       assert.ok(contents.includes('<link rel="modulepreload" href="assets/'+asset+'">'));
   }
   if(file==='assets/reader.js')assert.ok(contents.includes('const requested="'+slug+'";'));
   if(file.endsWith(slug+'.html'))assert.ok(contents.includes('id="'+slug+'-c1"'));
 }
 assert.equal(fs.readFileSync(path.join(root,'books/sample.html'),'utf8'),old);
 syncManifests(root,{check:true});
 syncManifests(path.join(root,slug),{solo:true,check:true});
 assert.throws(()=>publishOne({...args,write:true}),/slug 已登錄/);
 assert.deepEqual(publishOne({root,slug,source:input,approvedHash:hash(input)}).changes,[]);
});

test('standalone package refuses an intermediate link in the output path',t=>{
 const root=makeFixture(t),slug='sample',input=Buffer.from(source('從前住在修院。'));
 const outside=fs.mkdtempSync(path.join(os.tmpdir(),'saint-outside-'));
 t.after(()=>fs.rmSync(outside,{recursive:true,force:true}));
 const real=path.join(outside,'real'),linked=path.join(outside,'linked');
 fs.mkdirSync(real);fs.mkdirSync(path.join(real,'nested'));
 fs.symlinkSync(real,linked,process.platform==='win32'?'junction':'dir');
 const args={root,slug,source:input,approvedHash:hash(input),standaloneOnly:true,write:true};
 assert.throws(()=>publishOne({...args,packageDir:path.join(linked,'nested','out')}),/符號連結/);
 assert.ok(!fs.existsSync(path.join(real,'nested','out')));
});

test('publish CLI handles a source and output path containing spaces and Unicode',t=>{
 const outside=fs.mkdtempSync(path.join(os.tmpdir(),'saint-cli-'));
 t.after(()=>fs.rmSync(outside,{recursive:true,force:true}));
 const sourcePath=path.join(outside,'核准 文章.md'),metaPath=path.join(outside,'公開 資料.json');
 const slug='windows-cli-fixture',input=Buffer.from(source('這是測試段落。'));
 fs.writeFileSync(sourcePath,input);
 fs.writeFileSync(metaPath,JSON.stringify(metadata(slug)));
 const packageDir=path.join(outside,'獨立 候選');
 const plan=JSON.parse(execFileSync(process.execPath,[path.join(repo,'scripts/publish-one.mjs'),
   '--slug',slug,'--source',sourcePath,'--approved-sha256',hash(input),'--new-preview',
   '--meta',metaPath,'--standalone-only','--package-dir',packageDir],{encoding:'utf8'}));
 assert.equal(plan.mode,'standalone-dry-run');
 assert.equal(plan.changes.length,14);
 assert.ok(!fs.existsSync(packageDir));
});

test('CRLF checkout templates produce the same standalone package bytes',t=>{
 const root=makeFixture(t),slug='sample',input=Buffer.from(source('從前住在修院。'));
 const args={root,slug,source:input,approvedHash:hash(input),standaloneOnly:true};
 for(const file of [...shellFiles,'sw.js']){
   const dest=path.join(root,file);
   fs.writeFileSync(dest,fs.readFileSync(dest,'utf8').replace(/\r\n/g,'\n'));
 }
 const lf=publishOne(args);
 for(const file of [...shellFiles,'sw.js']){
   const dest=path.join(root,file);
   fs.writeFileSync(dest,fs.readFileSync(dest,'utf8').replace(/\n/g,'\r\n'));
 }
 assert.deepEqual(publishOne(args).changes,lf.changes);
});

test('legacy quotation, emphasis, icon and note markup survive a local edit byte for byte',()=>{
 const wrap=body=>'<main class="book"><div class="wrap">'+body+'</div></main>\n';
 const old=wrap('<svg><path d="M0 1"/></svg><p class="meta">卷首</p>'+
   '<blockquote data-dominic-note-key="abc">平安<strong>喜樂</strong></blockquote><p>昨日</p>');
 const rendered=wrap('<svg><path d="M0 1" /></svg><p class="meta"><em>卷首</em></p>'+
   '<blockquote>\n<p>平安<strong>喜樂</strong></p>\n</blockquote><p>昨日</p>');
 assert.equal(preserveNoteKeys(old,rendered),old);
 const change={[noteKey('昨日')]:noteKey('今日')};
 assert.equal(preserveNoteKeys(old,rendered.replace('昨日','今日'),change),
   old.replace('<p>昨日','<p data-note-key="'+noteKey('昨日')+'">今日'));
 const quote=preserveNoteKeys(old,rendered.replace('平安','幸福'),{abc:noteKey('幸福喜樂')});
 assert.equal(quote,old.replace('平安','幸福'));
 assert.equal(preserveNoteKeys(quote,rendered.replace('平安','幸福')),quote);
});

test('retain structured quotes and allow real formatting changes',()=>{
 const wrap=body=>'<main class="book"><div class="wrap">'+body+'</div></main>\n';
 const before=wrap('<blockquote>甲</blockquote>');
 const multi=wrap('<blockquote><p>甲</p><p>乙</p></blockquote>');
 assert.equal(preserveNoteKeys(before,multi),multi);
 const nested=wrap('<blockquote><p>甲</p></blockquote>');
 assert.equal(preserveNoteKeys(nested,nested),nested);
 assert.equal(preserveNoteKeys(before,wrap('<blockquote><p><em>甲</em></p></blockquote>')),
   wrap('<blockquote><em>甲</em></blockquote>'));
});
