importScripts('./offline-manifest.js');
const {revision,shell,fragments,indexes}=self.READER_RELEASE;
const base=new URL(self.registration.scope);
const prefix='saint-reader:'+base.pathname+':';
const shellName=prefix+'shell:'+revision;
const booksName=prefix+'books';
const indexesName=prefix+'indexes';
const urlFor=path=>new URL(path,base).href;
const bookKey=(path,digest)=>urlFor(path)+'?offline='+digest;
const pathOf=url=>url.origin===base.origin&&url.pathname.startsWith(base.pathname)
  ?url.pathname.slice(base.pathname.length):null;
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
  n=>n.toString(16).padStart(2,'0')).join('');
const verified=async(response,expected)=>response.ok&&!response.redirected&&await digest(await response.clone().arrayBuffer())===expected;

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(shellName);
    try{
      await Promise.all(Object.entries(shell).map(async([path,expected])=>{
        const response=await fetch(urlFor(path),{cache:'reload'});
        if(!await verified(response,expected))throw new Error('Release asset unavailable: '+path);
        await cache.put(urlFor(path),response);
      }));
    }catch(error){
      await caches.delete(shellName);
      throw error;
    }
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    await Promise.all((await caches.keys()).filter(name=>name.startsWith(prefix+'shell:')&&name!==shellName).map(name=>caches.delete(name)));
    const cache=await caches.open(booksName);
    await Promise.all((await cache.keys()).map(entry=>{
      const url=new URL(entry.url),path=pathOf(url),expected=fragments[path];
      return !expected||entry.url!==bookKey(path,expected)?cache.delete(entry):undefined;
    }));
    const idx=await caches.open(indexesName);
    await Promise.all((await idx.keys()).map(entry=>{
      const url=new URL(entry.url),path=pathOf(url),expected=indexes[path];
      return !expected||entry.url!==bookKey(path,expected)?idx.delete(entry):undefined;
    }));
    await self.clients.claim();
  })());
});

// Storage may be evicted while the service worker is still registered.
const readShell=async(path,navigation=false)=>{
  const url=urlFor(path);
  try{
    const cache=await caches.open(shellName);
    const cached=await cache.match(url);
    if(cached)return cached;
    const response=await fetch(url,{cache:'no-store'});
    if(await verified(response,shell[path])){
      await cache.put(url,response.clone());
      return response;
    }
  }catch{}
  return navigation?new Response('離線介面尚未儲存或已被清除。請重新連線後重開本站。',{
    status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}
  }):unavailable('release');
};
const unavailable=(reason)=>new Response('',{status:503,headers:{'X-Reader-Unavailable':reason}});
const readBook=async(request,path,expected)=>{
  let reason='offline';
  try{
    const network=await fetch(request,{cache:'no-store'});
    if(await verified(network,expected))return network;
    reason=network.ok?'release':'network';
  }catch{}
  const cache=await caches.open(booksName);
  return (await cache.match(bookKey(path,expected)))||unavailable(reason);
};
self.addEventListener('fetch',event=>{
  const {request}=event;
  if(request.method!=='GET')return;
  const url=new URL(request.url),path=pathOf(url);
  if(path===null)return;
  if(request.mode==='navigate'){
    const entry=path===''?'index.html':path.replace(/\/?$/,'/index.html');
    const nav=Object.hasOwn(shell,path)&&path.endsWith('index.html')?path:entry;
    if(Object.hasOwn(shell,nav)){
      event.respondWith(readShell(nav,true));
    }
    return;
  }
  if(url.search)return;
  if(Object.hasOwn(shell,path)){
    event.respondWith(readShell(path));
  }else if(Object.hasOwn(indexes,path)){
    event.respondWith((async()=>{
      const cache=await caches.open(indexesName);
      try{
        const response=await fetch(request,{cache:'no-store'});
        if(await verified(response,indexes[path])){
          await cache.put(bookKey(path,indexes[path]),response.clone());
          return response;
        }
      }catch{}
      return (await cache.match(bookKey(path,indexes[path])))||unavailable('offline');
    })());
  }else if(Object.hasOwn(fragments,path)){
    event.respondWith(readBook(request,path,fragments[path]));
  }
});

// Only a reader that successfully opened a book requests a download.
// The page supplies the exact bytes even when its first visit is not yet controlled.
self.addEventListener('message',event=>{
  const {type,path,bytes}=event.data||{};
  const reply=event.ports[0];
  if(type!=='save-book'||!reply||!event.source?.url||pathOf(new URL(event.source.url))===null)return;
  event.waitUntil((async()=>{
    try{
      if(typeof path!=='string'||!Object.hasOwn(fragments,path)||!(bytes instanceof ArrayBuffer)||
        await digest(bytes)!==fragments[path])throw new Error('Book does not match this release');
      const cache=await caches.open(booksName);
      await cache.put(bookKey(path,fragments[path]),new Response(bytes,{headers:{'Content-Type':'text/html; charset=utf-8','X-Reader-Offline':'1'}}));
      reply.postMessage(true);
    }catch{reply.postMessage(false)}
  })());
});

// Only an explicit request from the shelf may activate a staged release.
// Existing tabs keep their documents and playback state.
self.addEventListener('message',event=>{
  const port=event.ports[0],type=event.data?.type;
  if(port&&type==='reader-revision'){port.postMessage(revision);return}
  if(!port||!['listed-books','apply-release'].includes(type))return;
  event.waitUntil((async()=>{
    try{
      const cache=await caches.open(shellName);
      const response=await cache.match(urlFor('catalog.json'));
      if(!response||!await verified(response,shell['catalog.json']))throw Error();
      if(type==='listed-books'){
        const {books}=await response.json();
        port.postMessage(books.filter(b=>b.listed===true).map(({slug,name})=>({slug,name})));
        return;
      }
      if(!(await Promise.all(Object.keys(shell).map(path=>cache.match(urlFor(path))))).every(Boolean))throw Error();
      await self.skipWaiting();
      port.postMessage(true);
    }catch{port.postMessage(false)}
  })());
});
