export function createOffline(notice){
  let registration=null,waiting=false,message='';
  let current,offered,busy=false,lastCheck=0;
  const panel=document.createElement('p');
  panel.className='route-status';
  panel.setAttribute('role','status');
  panel.hidden=true;
  document.getElementById('shelfTitle').before(panel);
  const show=(text,label,click)=>{
    panel.textContent=text+' ';
    if(label){
      const button=document.createElement('button');
      button.type='button';button.textContent=label;button.onclick=click;
      panel.append(button);
    }
    panel.hidden=false;
  };
  const ask=(target,type)=>new Promise((resolve,reject)=>{
    const channel=new MessageChannel();
    const timer=setTimeout(()=>{channel.port1.close();reject()},10000);
    channel.port1.onmessage=({data})=>{
      clearTimeout(timer);channel.port1.close();
      if(data)resolve(data);else reject();
    };
    target.postMessage({type},[channel.port2]);
  });
  const inspect=async()=>{
    const target=registration?.waiting;
    if(!current||!target||offered===target||busy)return;
    offered=target;
    try{
      const books=await ask(target,'listed-books');
      if(registration.waiting!==target)return;
      const names=books.filter(b=>!current.has(b.slug)).map(b=>b.name);
      if(!names.length)return;
      const apply=async()=>{
        if(busy||document.getElementById('homeMain').hidden)return;
        busy=true;
        show('正在更新書目…');
        try{
          if(!navigator.onLine||target!==registration.waiting)throw Error();
          await ask(target,'apply-release');
          for(let i=0;i<100&&(worker.controller!==target||target.state!=='activated');i++)
            await new Promise(resolve=>setTimeout(resolve,100));
          if(worker.controller!==target||target.state!=='activated')throw Error();
          if(!document.getElementById('homeMain').hidden&&!location.hash&&!location.search)location.reload();
          else show('書目已更新，重新整理即可查看。','重新整理',()=>location.reload());
        }catch{
          show('暫時無法更新，原書目仍可使用。','重試',apply);
        }finally{busy=false}
      };
      show('新增傳記：'+names.join('、'),'更新書目',apply);
      render();
    }catch{offered=null}
  };
  const check=()=>{
    if(!registration||!current||document.hidden||!navigator.onLine)return;
    inspect();
    if(registration.waiting||registration.installing)return;
    const now=Date.now();
    if(now-lastCheck<900000)return;
    lastCheck=now;
    registration.update().catch(()=>{});
  };
  const watch=listed=>{
    if(!listed.length)return;
    current=new Set(listed.map(b=>b.slug));
    lastCheck=Date.now(); // registration already checks at startup
    worker?.addEventListener('controllerchange',()=>{
      if(offered&&!busy&&!registration.waiting){
        offered=null;
        show('其他分頁已更新書目。','重新整理',()=>location.reload());
      }
    });
    inspect();
    for(const type of ['focus','pageshow','online'])window.addEventListener(type,check);
    document.addEventListener('visibilitychange',check);
  };
  const render=()=>{
    notice.textContent=!navigator.onLine?'目前離線。可閱讀已儲存的傳記。':
      waiting?'新版已備妥。'+(panel.hidden?'關閉本站分頁後重新開啟即可更新。':'可在首頁更新書目。'):message;
    notice.hidden=!notice.textContent;
  };
  const worker=navigator.serviceWorker;
  // Pin the label to this document, even if another tab activates an update.
  const initialWorker=worker?.controller;
  const registered=worker?.register(new URL('../sw.js',import.meta.url),{updateViaCache:'none'})
    .then(value=>{
      registration=value;
      worker.ready.then(ready=>ask(initialWorker||ready.active,'reader-revision'))
        .then(id=>{document.getElementById('verNote').textContent='頁面版本：'+id})
        .catch(()=>{});
      const update=()=>{waiting=!!value.waiting;render();inspect();if(!waiting&&!busy)panel.hidden=true};
      value.addEventListener('updatefound',()=>value.installing?.addEventListener('statechange',update));
      value.installing?.addEventListener('statechange',update);
      update();
      return value;
    }).catch(()=>null);
  window.addEventListener('offline',render);
  window.addEventListener('online',render);
  render();
  let saveGeneration=0;
  const save=async(path,bytes,cached)=>{
    const generation=++saveGeneration;
    if(!navigator.onLine)return;
    if(cached){message='目前使用已儲存的離線副本。';render();return}
    message='正在準備這本傳記的離線副本…';render();
    let timer=0;
    const saved=await Promise.race([
      (async()=>{
        if(!await registered)return false;
        const ready=await worker.ready;
        const target=worker.controller||ready.active;
        if(!target)return false;
        return new Promise(resolve=>{
          const channel=new MessageChannel();
          channel.port1.onmessage=event=>{channel.port1.close();resolve(event.data===true)};
          try{target.postMessage({type:'save-book',path,bytes},[channel.port2])}
          catch{channel.port1.close();resolve(false)}
        });
      })().catch(()=>false),
      new Promise(resolve=>{timer=setTimeout(()=>resolve(false),15000)})
    ]);
    clearTimeout(timer);
    if(generation!==saveGeneration)return;
    message=saved?'這本傳記已儲存，可離線閱讀。':'這本傳記尚未儲存供離線閱讀。';
    render();
  };
  const clear=()=>{saveGeneration++;message='';render()};
  return {save,clear,watch};
}
