import fs from 'node:fs';
import {writeIndex} from './search-index.mjs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {cardHtml,bookNav,validSlug} from './render-book.mjs';
const args=process.argv.slice(2),slug=args[0];
if(!validSlug(slug)||!args.includes('--confirmed'))throw new Error('取得 Leon 明確同意加入首頁後才執行：node scripts/set-listed.mjs <slug> --confirmed');
const root=path.resolve(import.meta.dirname,'..'),file=path.join(root,'catalog.json');
const catalog=JSON.parse(fs.readFileSync(file,'utf8')),target=catalog.books.find(b=>b.slug===slug);
if(!target)throw new Error('尚未產生傳記候選檔');
if(target.listed){console.log('已在首頁書目');process.exit(0)}
const metaFile=key=>path.join(root,'books',key+'.meta.json'),targetMeta=JSON.parse(fs.readFileSync(metaFile(slug),'utf8'));
target.cardHtml=cardHtml(targetMeta,target.minutes);target.listed=true;
catalog.books=[target,...catalog.books.filter(b=>b!==target)];
const listed=catalog.books.filter(b=>b.listed);
for(let i=0;i<Math.min(2,listed.length);i++){
 const row=listed[i],nav=bookNav(listed[i-1],listed[i+1]),meta=JSON.parse(fs.readFileSync(metaFile(row.slug),'utf8'));
 const fragment=path.join(root,row.fragment),before=fs.readFileSync(fragment,'utf8');
 const after=before.replace(/(<nav class="booknav (?:top|bottom)" aria-label="切換聖人[^"]*">)[\s\S]*?(<\/nav>)/g,'$1'+nav+'$2');
 if(before!==after)fs.writeFileSync(fragment,after);
 if(meta.navHtml!==nav||!meta.listed){meta.navHtml=nav;meta.listed=true;fs.writeFileSync(metaFile(row.slug),JSON.stringify(meta,null,2)+'\n')}
}
fs.writeFileSync(file,JSON.stringify(catalog,null,2)+'\n');
for(const row of listed.slice(0,2))writeIndex(root,row.slug);
execFileSync(process.execPath,[path.join(root,'scripts','offline-manifest.mjs')]);
console.log('已更新本地候選書目與相鄰導覽；尚未推送 GitHub。');
