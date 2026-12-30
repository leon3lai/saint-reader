import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {hash} from '../scripts/offline-manifest.mjs';
import {publishOne} from '../scripts/publish-one.mjs';
import {installStandalone} from '../scripts/install-standalone.mjs';

const root=path.resolve(import.meta.dirname,'..'),slug='install-fixture';
const put=(file,bytes)=>fs.writeFileSync(file,bytes);
function fixture(t){
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'saint-install-test-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const target=path.join(temp,'website'),packageDir=path.join(temp,'package');
  fs.mkdirSync(target);
  execFileSync('git',['init','-q',target]);
  put(path.join(target,'index.html'),'<a class="bookcard" href="#existing" data-key="existing">Existing</a>');
  put(path.join(target,'untouched.txt'),'unchanged');
  const source=Buffer.from('# 合成單篇\n\n## 生平\n\n合成文字。\n');
  publishOne({root,slug,source,approvedHash:hash(source),standaloneOnly:true,packageDir,
    newPreview:true,metadata:{slug,listed:false,name:'合成單篇',english:'Fixture',coverLines:['測試'],
      recap:{[slug+'-c1']:'章節摘要'}},write:true});
  return {slug,target,packageDir};
}

test('dry-run is read-only, write matches the plan and reapplying is a no-op',t=>{
  const args=fixture(t);
  const before=fs.readdirSync(args.target).sort();
  const dry=installStandalone(args);
  assert.equal(dry.changes.length,14);
  assert.deepEqual(fs.readdirSync(args.target).sort(),before);
  assert.deepEqual(installStandalone({...args,write:true}).changes,dry.changes);
  for(const {file,sha256} of dry.changes)assert.equal(hash(fs.readFileSync(path.join(args.target,file))),sha256);
  assert.equal(fs.readFileSync(path.join(args.target,'untouched.txt'),'utf8'),'unchanged');
  assert.deepEqual(installStandalone({...args,write:true}).changes,[]);
});

test('corrupt data, traversal, duplicated checksum and unexpected files are rejected before writing',t=>{
  const args=fixture(t),root=path.join(args.packageDir,slug);
  const sums=path.join(args.packageDir,'SHA256SUMS'),initial=fs.readFileSync(sums,'utf8');
  const css=path.join(root,'assets/reader.css'),original=fs.readFileSync(css);
  const reject=(pattern)=>{
    assert.throws(()=>installStandalone({...args,write:true}),pattern);
    assert.ok(!fs.existsSync(path.join(args.target,slug)));
  };
  put(css,'changed');reject(/SHA-256 不符/);put(css,original);
  put(sums,initial+('0'.repeat(64)+'  '+slug+'/../index.html\n'));reject(/非法/);
  put(sums,initial+initial.split('\n')[0]+'\n');reject(/重複/);put(sums,initial);
  put(path.join(root,'extra.txt'),'extra');reject(/額外檔案/);fs.unlinkSync(path.join(root,'extra.txt'));
  fs.unlinkSync(css);fs.symlinkSync(path.join(args.target,'index.html'),css);
  reject(/一般檔案/);
});

test('listed slugs, redirects, symlinks and incomplete existing previews are never replaced',t=>{
  const args=fixture(t),dest=path.join(args.target,slug),homepage=path.join(args.target,'index.html');
  const old=fs.readFileSync(homepage);
  put(homepage,'<a class="bookcard" href="#install-fixture" data-key="install-fixture">Listed</a>');
  assert.throws(()=>installStandalone({...args,write:true}),/正式書目/);
  assert.ok(!fs.existsSync(dest));put(homepage,old);
  const catalog=path.join(args.target,'catalog.json');
  put(catalog,JSON.stringify({books:[{slug,listed:true}]}));
  assert.throws(()=>installStandalone({...args,write:true}),/正式書目/);
  assert.ok(!fs.existsSync(dest));fs.unlinkSync(catalog);
  fs.symlinkSync(args.packageDir,dest);
  assert.throws(()=>installStandalone({...args,write:true}),/一般單篇目錄/);
  assert.ok(fs.lstatSync(dest).isSymbolicLink());fs.unlinkSync(dest);
  fs.mkdirSync(dest);
  const redirect=path.join(dest,'index.html');
  put(redirect,'<meta http-equiv="refresh" content="0;url=../">');
  assert.throws(()=>installStandalone({...args,write:true}),/缺檔/);
  assert.match(fs.readFileSync(redirect,'utf8'),/refresh/);
  fs.rmSync(dest,{recursive:true});
  installStandalone({...args,write:true});
  const missing=path.join(dest,'assets/reader.js');fs.unlinkSync(missing);
  assert.throws(()=>installStandalone({...args,write:true}),/缺檔/);
  assert.ok(!fs.existsSync(missing));
});
