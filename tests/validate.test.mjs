import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {validate} from '../scripts/validate.mjs';

const makeReader=(t,{card=37,cover=37,stored=37,listed=true}={})=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'reader-minutes-'));
 t.after(()=>fs.rmSync(root,{force:true,recursive:true}));
 fs.mkdirSync(path.join(root,'books'));
 fs.mkdirSync(path.join(root,'sample'));
 const write=(name,content)=>fs.writeFileSync(path.join(root,name),content);
 write('index.html','<link href="assets/reader.css"><script src="assets/reader.js"></script>');
 write('catalog.json',JSON.stringify({version:1,books:[{
  slug:'sample',minutes:37,listed,fragment:'books/sample.html',
  cardHtml:listed?'<a><small>閱讀時間約 '+card+' 分鐘<em class="bprog"></em></small></a>':'',
 }]}));
 write('sample/index.html','<script>location.replace("../?b=sample"+location.hash)</script>');
 write('books/sample.meta.json',JSON.stringify({slug:'sample',listed}));
 write('books/sample.html','<main class="book" id="book-sample" data-min="'+stored+'">'
  +'<p class="time">全文約 16,580 字・閱讀時間約 '+cover+' 分鐘</p>'
  +'<template class="navtpl"></template><script type="application/json" class="recapdata">{}</script></main>');
 return root;
};

test('catalog, shelf and cover agree for a listed book',t=>{
 assert.equal(validate(makeReader(t)).listed,1);
});
test('a listed card cannot advertise 20 minutes for a 37-minute book',t=>{
 assert.throws(()=>validate(makeReader(t,{card:20})),/shelf card reading minutes differ from catalog for sample/);
});
test('the visible cover time must match the catalog even for direct previews',t=>{
 assert.throws(()=>validate(makeReader(t,{cover:20,listed:false})),/cover reading minutes differ from catalog for sample/);
});
test('the reader data-min value must match the catalog',t=>{
 assert.throws(()=>validate(makeReader(t,{stored:20})),/cover data-min differs from catalog for sample/);
});
