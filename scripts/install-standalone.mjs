import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {parseArgs} from 'node:util';
import {parseHTML} from 'linkedom';
import {hash,shellFiles,syncManifests} from './offline-manifest.mjs';
import {validSlug} from './render-book.mjs';

const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false});
const read=file=>{
  assert.ok(stat(file)?.isFile(),'必須是一般檔案：'+file);
  return fs.readFileSync(file, {flag:fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW});
};
const documentOf=bytes=>parseHTML(bytes.toString()).document;
const inside=(root,file)=>{
  const relative=path.relative(root,file);
  return !relative||(!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep));
};
function directory(file){
  const absolute=path.resolve(file),{root}=path.parse(absolute);
  let current=root;
  for(const name of absolute.slice(root.length).split('/').filter(Boolean)){
    current=path.join(current,name);
    assert.ok(stat(current)?.isDirectory(),'目錄不存在或是符號連結：'+current);
  }
  return absolute;
}
const sorted=items=>[...items].sort();
function names(dir){
  assert.ok(stat(dir)?.isDirectory(),'必須是一般目錄：'+dir);
  return sorted(fs.readdirSync(dir));
}
function inventory(dir,expected){
  // Accept exactly the directories and regular files implied by the allowlist.
  const directories=new Map();
  for(const filename of expected){
    let parent='';
    for(const name of filename.split('/')){
      if(!directories.has(parent))directories.set(parent,new Set());
      directories.get(parent).add(name);
      parent=parent?parent+'/'+name:name;
    }
  }
  for(const [relative,children] of directories)
    assert.deepEqual(names(path.join(dir,relative)),sorted(children),'單篇目錄含額外檔案或缺檔：'+relative);
  return new Map(expected.map(file=>[file,read(path.join(dir,file))]));
}
function verifyRelease(dir,files,slug,{legacy=false}={}){
  const fragment='books/'+slug+'.html';
  const {books}=JSON.parse(files.get('catalog.json'));
  assert.equal(books.length,1);
  const entry=books[0];
  assert.deepEqual([entry.slug,entry.fragment,entry.listed,entry.cardHtml],[slug,fragment,false,''],'單篇書目身分不符');
  assert.ok([entry.name,entry.english].every(name=>typeof name==='string'&&name.trim()),'缺少單篇書名');
  const index=documentOf(files.get('index.html'));
  assert.equal(index.querySelector('link[rel=canonical]')?.getAttribute('href'),
    'https://leon3lai.github.io/saint-reader/'+slug+'/','單篇網址不符');
  assert.equal(index.querySelector('meta[name=robots]')?.getAttribute('content'),'noindex','缺少單篇 noindex');
  const body=documentOf(files.get(fragment));
  assert.equal(body.querySelector('main.book')?.id,'book-'+slug,'正文並非指定單篇');
  if(legacy){
    const manifest=files.get('offline-manifest.js').toString().match(/^self\.READER_RELEASE = (\{[\s\S]*\});\s*$/);
    assert.ok(manifest,'舊版離線清單無法辨認');
    const {shell,fragments,indexes}=JSON.parse(manifest[1]);
    const actual=file=>hash(files.get(file));
    assert.deepEqual(shell,Object.fromEntries([...shellFiles,'assets/search-manifest.js'].map(file=>[file,actual(file)])));
    assert.deepEqual(fragments,{[fragment]:actual(fragment)});
    assert.deepEqual(indexes,{});
  }else syncManifests(dir,{check:true,solo:true});
  return {entry,body};
}
function verifyTarget(target,slug){
  const gitRoot=execFileSync('git',['-C',target,'rev-parse','--show-toplevel'],{encoding:'utf8'}).trim();
  assert.equal(gitRoot,target,'目標必須是 Git checkout 根目錄');
  const shelf=documentOf(read(path.join(target,'index.html')));
  const cards=[...shelf.querySelectorAll('a.bookcard')];
  const catalog=path.join(target,'catalog.json');
  if(stat(catalog)){
    const {books}=JSON.parse(read(catalog));
    assert.ok(Array.isArray(books)&&books.every(book=>validSlug(book.slug)&&typeof book.listed==='boolean'),'網站書目無法辨認');
    assert.ok(!books.some(book=>book.slug===slug&&book.listed),'該 slug 已列入正式書目');
  }else{
    assert.ok(cards.length&&cards.every(card=>validSlug(card.dataset.key)),'正式首頁書目無法辨認');
  }
  assert.ok(!cards.some(card=>card.dataset.key===slug||card.getAttribute('href')==='#'+slug),'該 slug 已列入正式書目');
}
export function installStandalone({packageDir,target,slug,write=false}){
  assert.ok(validSlug(slug)&&!['assets','books','preview','scripts','search','tests'].includes(slug),'無效或保留 slug');
  const bundle=directory(packageDir);
  target=directory(target);
  const dest=path.join(target,slug);
  assert.ok(!inside(target,bundle)&&!inside(bundle,target),'候選包與目標 checkout 必須分開');
  assert.deepEqual(names(bundle),sorted(['SHA256SUMS',slug]),'必須是單篇候選包');
  const expected=sorted([...shellFiles,'sw.js','offline-manifest.js','assets/search-manifest.js','books/'+slug+'.html','search/'+slug+'.json']);
  const candidate=inventory(path.join(bundle,slug),expected);
  const sums=new Map();
  for(const line of read(path.join(bundle,'SHA256SUMS')).toString().trimEnd().split('\n')){
    const match=line.match(/^([0-9a-f]{64})  ([a-z0-9./-]+)$/);
    assert.ok(match&&match[2].startsWith(slug+'/'),'非法校驗清單路徑');
    const file=match[2].slice(slug.length+1);
    assert.ok(candidate.has(file)&&!sums.has(file),'校驗清單有非法或重複路徑：'+file);
    sums.set(file,match[1]);
  }
  assert.deepEqual(sorted(sums.keys()),expected,'校驗清單未涵蓋全部檔案');
  for(const [file,bytes] of candidate)assert.equal(hash(bytes),sums.get(file),'SHA-256 不符：'+file);
  const next=verifyRelease(path.join(bundle,slug),candidate,slug);
  verifyTarget(target,slug);
  let original=new Map();
  if(stat(dest)){
    assert.ok(stat(dest).isDirectory(),'既有路徑不是一般單篇目錄');
    const index='search/'+slug+'.json';
    const legacy=slug==='dominic-silos'&&!stat(path.join(dest,'search'));
    original=inventory(dest,legacy?expected.filter(file=>file!==index):expected);
    const previous=verifyRelease(dest,original,slug,{legacy});
    assert.deepEqual([next.entry.name,next.entry.english],[previous.entry.name,previous.entry.english],'既有單篇是另一部傳記');
    for(const anchor of previous.body.querySelectorAll('[id]'))
      assert.ok(next.body.getElementById(anchor.id),'錨點遺失：'+anchor.id);
    const headings=new Map([...next.body.querySelectorAll('[data-nav]')].map(node=>[node.dataset.nav,node.textContent.trim()]));
    for(const heading of previous.body.querySelectorAll('[data-nav]'))
      assert.equal(headings.get(heading.dataset.nav),heading.textContent.trim(),'章節錨點遺失或變更：'+heading.dataset.nav);
    const aliases=body=>[...body.querySelectorAll('[data-note-key],[data-dominic-note-key]')]
      .map(node=>node.dataset.noteKey||node.dataset.dominicNoteKey);
    const nextAliases=new Set(aliases(next.body));
    for(const key of aliases(previous.body))assert.ok(nextAliases.has(key),'舊筆記鍵遺失：'+key);
  }
  const changes=expected.filter(file=>!original.has(file)||!candidate.get(file).equals(original.get(file)))
    .map(file=>({file:slug+'/'+file,previous:original.has(file)?hash(original.get(file)):null,sha256:sums.get(file)}));
  if(write&&changes.length){
    const stage=fs.mkdtempSync(path.join(path.dirname(target),'.standalone-install-'));
    const prepared=path.join(stage,'prepared'),backup=path.join(stage,'backup');
    try{
      for(const [file,bytes] of candidate){
        const output=path.join(prepared,file);
        fs.mkdirSync(path.dirname(output),{recursive:true});
        fs.writeFileSync(output,bytes);
      }
      verifyTarget(target,slug);
      if(original.size){
        const current=inventory(dest,[...original.keys()]);
        assert.deepEqual(current,original,'目標單篇在檢查後發生變更');
        fs.renameSync(dest,backup);
      }
      try{
        assert.ok(!stat(dest),'目標單篇在檢查後出現');
        fs.renameSync(prepared,dest);
      }catch(error){
        if(stat(backup)&&!stat(dest))fs.renameSync(backup,dest);
        throw error;
      }
      if(stat(backup))fs.rmSync(backup,{recursive:true});
    }finally{
      if(stat(backup))console.error('既有單篇備份保留於：'+backup);
      else fs.rmSync(stage,{recursive:true,force:true});
    }
  }
  return {slug,mode:write?'write-local':'dry-run',changes};
}
if(process.argv[1]&&path.resolve(process.argv[1])===import.meta.filename){
  const {values}=parseArgs({options:{package:{type:'string'},target:{type:'string'},slug:{type:'string'},write:{type:'boolean'}}});
  assert.ok(values.package&&values.target&&values.slug,'需指定 --package、--target 和 --slug');
  console.log(JSON.stringify(installStandalone({...values,packageDir:values.package}),null,2));
}
