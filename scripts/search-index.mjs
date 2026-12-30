import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {parseHTML} from 'linkedom';

export const BLOCKS='.wrap p,.wrap li,.wrap h2,.wrap h3,.wrap h4,.wrap dt,.wrap dd,.wrap blockquote,.wrap .card';
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export function buildIndex(html,slug){
 const {document}=parseHTML(html);
 const book=document.querySelector('main.book');
 if(!book||book.dataset.key!==slug)throw new Error('Invalid book '+slug);
 const blocks=[...book.querySelectorAll(BLOCKS)];
 const entries=[];
 blocks.forEach((el,i)=>{
  if(el.closest('.toc,.booknav,.end')||(el.closest('.card')&&!el.classList.contains('card')))return;
  const text=el.textContent;
  if(!text)return;
  entries.push([i,text,el.closest('section')?.querySelector('h2')?.textContent||'']);
 });
 return {version:1,slug,fragment:sha(Buffer.from(html)),entries};
}
export function writeIndex(root,slug){
 const html=fs.readFileSync(path.join(root,'books',slug+'.html'),'utf8');
 const output=JSON.stringify(buildIndex(html,slug))+'\n';
 fs.mkdirSync(path.join(root,'search'),{recursive:true});
 fs.writeFileSync(path.join(root,'search',slug+'.json'),output);
 return output;
}
