import fs from 'node:fs';
import assert from 'node:assert/strict';
import {buildIndex} from './search-index.mjs';
const root=new URL('../',import.meta.url);
const {books}=JSON.parse(fs.readFileSync(new URL('catalog.json',root)));
for(const {slug,fragment} of books){
 const html=fs.readFileSync(new URL(fragment,root),'utf8');
 const expected=JSON.stringify(buildIndex(html,slug))+'\n';
 assert.equal(fs.readFileSync(new URL('search/'+slug+'.json',root),'utf8'),expected,'search index mismatch '+slug);
}
