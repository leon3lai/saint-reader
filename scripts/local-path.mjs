import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

export function plainDirectory(file){
  const absolute=path.resolve(file),{root}=path.parse(absolute);
  let current=root;
  for(const name of absolute.slice(root.length).split(path.sep).filter(Boolean)){
    current=path.join(current,name);
    assert.ok(fs.lstatSync(current,{throwIfNoEntry:false})?.isDirectory(),
      '目錄不存在或是符號連結：'+current);
  }
  // Resolve drive spelling and DOS 8.3 aliases only after checking every component.
  return fs.realpathSync.native(absolute);
}
