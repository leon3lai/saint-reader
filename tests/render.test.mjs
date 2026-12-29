import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {renderBook,publishLocal,bookNav,validSlug} from '../scripts/render-book.mjs';
const meta={slug:'sample',name:'聖人甲',english:'Sample Saint',coverLines:['古代','修士'],listed:false,recap:{'sample-c1':'甲是一位修士。','sample-c2':'甲照顧百姓。'},sayOverrides:{},card:null};
const text='# 聖人甲（Sample Saint）\n\n*虔誠的修士*\n\n*紀念日：1月1日*\n\n## 一、基本資料\n\n| 項目 | 內容 |\n| --- | --- |\n| 中文姓名 | 聖人甲 |\n\n## 二、事蹟\n\n### 1. 照顧百姓\n\n他照顧百姓。\n\n> 「彼此相愛。」\n\n## 主要參考資料\n\n1. [出處](https://example.com/)\n';
test('build from a single Markdown; IDs, table, TOC, reference link, recap',()=>{
 const r=renderBook(text,meta);
 assert.equal(r.warnings.length,0);assert.equal(r.chapters.length,3);
 assert.match(r.html,/<dl class="facts"><dt>中文姓名<\/dt><dd>聖人甲<\/dd>/);
 assert.match(r.html,/data-nav="sample-s1"/);assert.match(r.html,/data-to="sample-s1"/);
 assert.match(r.html,/<ol class="refs">/);assert.match(r.html,/href="https:\/\/example.com\//);
 assert.match(r.html,/<script type="application\/json" class="recapdata">/);
});
test('raw Markdown html is escaped, illegal slug/metadata rejected',()=>{
 const r=renderBook(text+'\n<script>alert(1)</script>\n',meta);
 assert.ok(r.html.includes('&lt;script&gt;'));assert.ok(!r.html.includes('<script>alert(1)'));
 assert.equal(validSlug('../bad'),false);assert.throws(()=>renderBook(text,{...meta,slug:'../bad'}));
});
test('missing chapter recap blocks local candidate publication',()=>{
 const r=renderBook(text,{...meta,recap:{}});
 assert.ok(r.warnings.length>=2);assert.throws(()=>publishLocal('unused',meta,r),/校對未完成/);
});
test('new books remain direct-link only regardless of metadata listed flag',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'saints-render-test-'));
 fs.writeFileSync(path.join(root,'catalog.json'),JSON.stringify({version:1,books:[]}));
 const result=renderBook(text,meta);publishLocal(root,{...meta,listed:true},result);
 const entry=JSON.parse(fs.readFileSync(path.join(root,'catalog.json'),'utf8')).books[0];
 assert.equal(entry.listed,false);assert.equal(entry.cardHtml,'');
 assert.match(fs.readFileSync(path.join(root,'sample','index.html'),'utf8'),/\.\.\/\?b=sample/);
 const indexed=JSON.parse(fs.readFileSync(path.join(root,'search','sample.json'),'utf8'));
 assert.equal(indexed.slug,'sample');
 assert.ok(indexed.entries.some(([,value])=>value.includes('他照顧百姓')));
 const updated=renderBook(text.replace('他照顧百姓。','他幫助病人。'),meta);
 publishLocal(root,meta,updated);
 const newIndex=JSON.parse(fs.readFileSync(path.join(root,'search','sample.json'),'utf8'));
 assert.notEqual(newIndex.fragment,indexed.fragment);
 assert.ok(newIndex.entries.some(([,value])=>value.includes('他幫助病人')));

 assert.equal(bookNav(null,null),'<span class="bn none"></span><span class="bn none"></span>');
});

test('render with an existing fragment keeps earlier subsection IDs',()=>{
 const original=renderBook(text,meta).html.replaceAll('sample-s1','sample-s18');
 const withSection=text.replace('### 1. 照顧百姓','### 新段落\n\n他拜訪鄰人。\n\n### 1. 照顧百姓');
 const result=renderBook(withSection,meta,original);
 assert.match(result.html,/id="sample-s18"[^>]+>1\. 照顧百姓/);
 assert.match(result.html,/id="sample-s19"[^>]+>新段落/);
 assert.equal(result.warnings.length,0);
});
test('the cover count uses Chinese body characters only',()=>{
 const source='# 聖人甲（Sample Saint）\n\n## 生平\n\n他於525年出生。\n\n## 史料補充\n\n這裡不計算。\n';
 assert.equal(renderBook(source,meta).words,7);
});
