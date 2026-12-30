export function createOffline(notice){
  let registration=null,waiting=false,message='';
  const render=()=>{
    notice.textContent=!navigator.onLine?'目前離線。可閱讀已儲存的傳記。':
      waiting?'新版已備妥。關閉本站分頁後重新開啟即可更新。':message;
    notice.hidden=!notice.textContent;
  };
  const worker=navigator.serviceWorker;
  const registered=worker?.register(new URL('../sw.js',import.meta.url),{updateViaCache:'none'})
    .then(value=>{
      registration=value;
      const update=()=>{waiting=!!value.waiting;render()};
      value.addEventListener('updatefound',()=>value.installing?.addEventListener('statechange',update));
      update();
      return value;
    }).catch(()=>null);
  window.addEventListener('offline',render);
  window.addEventListener('online',()=>{render();registration?.update().catch(()=>{})});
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
  return {save,clear};
}
