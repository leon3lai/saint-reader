import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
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
 const preview=publishOne(args);
 assert.equal(fs.readFileSync(target,'utf8'),before);
 assert.ok(preview.changes.some(x=>x.file==='sample/offline-manifest.js'));
 assert.ok(preview.changes.every(x=>!x.file.includes('other')));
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
 publishOne({root,slug:'sample',source:input,approvedHash:hash(input),write:true});
 assert.deepEqual(JSON.parse(fs.readFileSync(catalogPath)),catalog);
 assert.match(fs.readFileSync(path.join(root,'sample/index.html'),'utf8'),/location.replace/);
});
