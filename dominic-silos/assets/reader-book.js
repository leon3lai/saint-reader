import {createSpeechText,splitParts,endsName,endsScripture,GAP_SENT,GAP_PARA,GAP_HEAD,GAP_QUOTE,GAP_NAME,GAP_SCRIPTURE,gapMs} from './reader-speech.js';

export function createBookReader({$,root,glide,closeAll,esc,get,put,placeOf,posKey,posOf,snipOf,chOf,anchor,getBook,getReadable,toast,showToast,openRecapPanel,closeRecapPanel}){
const {sayFix,cleanSpeech}=createSpeechText(()=>getBook()?.dataset.key,(text,key)=>window.SaintPronunciation?.apply(text,key));
window.__sayFix=sayFix;
/* ================= voice reading ================= */
const synth=window.speechSynthesis;
const player=$('player');
const tts={on:false,playing:false,items:[],i:0,parts:[],pi:0,voice:null,rate:(+get('tts-rate')>=0.5&&+get('tts-rate')<=2?+get('tts-rate'):1.1),pitch:+(get('tts-pitch')||1),
  follow:get('tts-follow')!=='0',heads:false,skipRefs:get('tts-skiprefs')!=='0',sleepAt:0,sleepCh:false,startCh:null,gen:0,keep:null};
/* List the browser’s Chinese voices with Taiwanese Mandarin first. */
const missingVoice='目前沒有可用的中文語音。請在裝置設定安裝中文語音後重試。';
const voicesZh=()=>synth?synth.getVoices().filter(v=>/^(zh|cmn|yue)([-_]|$)/i.test(v.lang)):[];
const fillVoices=()=>{
  const sel=$('tVoice');let vs=voicesZh();
  const raw=v=>/^[a-z]{2,3}[-_]/i.test(v.name);
  const region=v=>{
    const l=(v.lang||'').replace(/_/g,'-').toLowerCase();
    if(/^yue/.test(l))return '粵語（香港）';
    if(/-tw$/.test(l))return '台灣';
    if(/-cn$/.test(l))return '中國大陸';
    if(/-hk$/.test(l))return '香港';
    if(/-sg$/.test(l))return '新加坡';
    if(/-mo$/.test(l))return '澳門';
    return v.lang||'中文';
  };
  const regionRank=v=>/TW/i.test(v.lang)?0:/CN/i.test(v.lang)?1:/HK|yue/i.test(v.lang)?2:/SG/i.test(v.lang)?3:4;
  const qualityRank=v=>(/enhanced|premium|加強|高品質|neural|natural/i.test(v.name)?0:1)+(raw(v)?2:0)+(v.localService===false?.5:0);
  vs.sort((a,b)=>regionRank(a)-regionRank(b)||qualityRank(a)-qualityRank(b)||a.name.localeCompare(b.name));
  const seen=new Set();
  vs=vs.filter(v=>{const key=v.voiceURI||JSON.stringify([v.name,v.lang,v.localService]);if(seen.has(key))return false;seen.add(key);return true});
  const counts={};const lab=v=>{
    const r=region(v);
    if(raw(v)){counts[r]=(counts[r]||0)+1;return r+'語音 '+counts[r]}
    const name=v.name.replace(/\s*[\(（][^)）]*(Taiwan|台灣|臺灣|Chinese|中文)[^)）]*[\)）]\s*/gi,' ').replace(/^(Microsoft|Google)\s*/i,'').trim();
    return name+'（'+r+'）';
  };
  sel.innerHTML=(vs.length?vs.map((v,k)=>'<option value="'+k+'">'+esc(lab(v))+'</option>').join(''):'<option>這台手機沒有中文聲音</option>');
  const saved=get('tts-voice');let k=vs.findIndex(v=>v.voiceURI===saved);if(k<0)k=Math.max(0,vs.findIndex(v=>v.name===saved));
  tts.voice=vs[k]||null;sel._vs=vs;sel._k=k;
  sel.selectedIndex=k;
  $('tVoiceNote').textContent=!vs.length?missingVoice:'顯示此瀏覽器提供的所有中文語音；實際可用項目依手機與瀏覽器而異。';
};
window.__fillVoices=fillVoices;
fillVoices();
if(synth){synth.addEventListener?.('voiceschanged',fillVoices);if('onvoiceschanged' in synth)synth.onvoiceschanged=fillVoices}
$('tTry').addEventListener('click',()=>{
  fillVoices();
  if(!tts.voice){speechError(missingVoice);return}
  unlock();
  if(tts.playing)pause();
  synth.cancel();
  const u=new SpeechSynthesisUtterance('您好，這是聖人傳記的語音導讀，現在試聽這個聲音。');
  u.lang=tts.voice.lang;u.voice=tts.voice;u.rate=tts.rate;u.pitch=tts.pitch;
  window.__tryU=u;
  u.onerror=()=>{
    if(window.__tryU===u&&!tts.playing&&tts.on)speechError('試聽失敗，請換一個中文語音再試。');
  };
  setTimeout(()=>{
    if(window.__tryU!==u||tts.playing||!tts.on)return;
    try{synth.speak(u)}catch{u.onerror()}
  },150);
});
$('tVoice').addEventListener('change',e=>{const el=e.target;
  const v=el._vs&&el._vs[+el.value];if(!v)return;
  tts.voice=v;el._k=+el.value;put('tts-voice',v.voiceURI||v.name);
  if(tts.playing)resumePart()});
const segPick=(box,attr,val)=>box.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset[attr]===String(val)));
const rates=[0.8,0.9,1,1.1,1.2,1.3,1.4,1.5];
const fmtR=r=>r.toFixed(2).replace(/0$/,'')+'×';
const showRate=r=>{const R=$('tRateR');R.value=r;R.style.setProperty('--fill',((r-0.5)/1.5*100)+'%');$('tRateV').textContent=r.toFixed(2)+'×';$('tRate').textContent=fmtR(r)};
const setRate=r=>{r=Math.round(Math.min(2,Math.max(0.5,r))*100)/100;put('tts-rate',r);if(tts.playing)liveRate(r);else{tts.rate=r;showRate(r)}};
const setPitch=p=>{tts.pitch=p;put('tts-pitch',p);segPick($('tPitches'),'p',p);if(tts.playing)resumePart()};
$('tRateR').addEventListener('input',e=>{const r=+e.target.value;if(tts.playing)liveRate(r);else showRate(r)});
$('tRateR').addEventListener('change',e=>setRate(+e.target.value));
$('tSlow').addEventListener('click',()=>setRate(tts.rate-0.05));
$('tFast').addEventListener('click',()=>setRate(tts.rate+0.05));
$('tRate').addEventListener('click',()=>setRate(rates.find(x=>x>tts.rate+0.001)||rates[0]));
$('tPitches').addEventListener('click',e=>{const b=e.target.closest('button[data-p]');if(b)setPitch(+b.dataset.p)});
const sw=(id,key,prop)=>{const b=$(id);b.setAttribute('aria-checked',tts[prop]);b.addEventListener('click',()=>{tts[prop]=!tts[prop];b.setAttribute('aria-checked',tts[prop]);put(key,tts[prop]?'1':'0');if(prop!=='follow'&&tts.on)buildItems(true)})};
sw('tFollow','tts-follow','follow');sw('tSkipRefs','tts-skiprefs','skipRefs');
setRate(tts.rate);setPitch(tts.pitch);segPick($('tSleep'),'s','0');
$('tSleep').addEventListener('click',e=>{const b=e.target.closest('button[data-s]');if(!b)return;segPick($('tSleep'),'s',b.dataset.s);
  tts.sleepCh=b.dataset.s==='ch';tts.sleepAt=(!tts.sleepCh&&+b.dataset.s)?Date.now()+b.dataset.s*60000:0;tts.startCh=tts.sleepCh?curItemCh():null;status()});

const SAY_SEL='.wrap p,.wrap li,.wrap h2,.wrap h3,.wrap h4,.wrap dt,.wrap blockquote,.wrap .card';
const sayKey=el=>[...getBook().querySelectorAll(SAY_SEL)].indexOf(el);
window.__ttsDump=()=>{buildItems();return tts.items.map(el=>({k:sayKey(el),t:cleanSpeech(el)}))};
const buildItems=(keepPlace)=>{
  const cur=tts.items[tts.i];
  tts.items=[...getBook().querySelectorAll(SAY_SEL)].filter(el=>{
    if(el.closest('.toc,.booknav,.end,.facts'))return false;
    if(el.classList.contains('meta')&&(el===getBook().querySelector('.wrap .meta')||el.textContent.includes('｜')))return false;
    if(el.closest('.card')&&el!==el.closest('.card'))return false;
    if(tts.skipRefs&&el.closest('.refs,#'+getBook().dataset.key+'-refs'))return false;
    if(tts.skipRefs){const sec=el.closest('section');const h=sec&&sec.querySelector('h2');if(h&&/參考資料|資料來源|史料說明|史料補充/.test(h.textContent))return false}
    if(el.tagName==='H1')return false;
    {const lab=x=>x&&/^\s*(中文)?近似發音[：:]?\s*$/.test(x.textContent);if(lab(el)||lab(el.previousElementSibling))return false}  /* the Chinese-letter spelling of Greek or Hebrew sounds like nonsense when spoken */
    if(el.tagName==='H2'){const sec=el.closest('section');if(sec&&![...sec.querySelectorAll('p,li,blockquote,.card')].some(x=>!x.closest('.facts,.toc')&&/[\u3400-\u9fff]/.test(x.textContent)))return false}
    if(/^H[34]$/.test(el.tagName))return false;  /* sub-headings are not read, only the chapter heading (H2) */
    if(el.classList.contains('label')){const n=el.nextElementSibling;if(n&&!/[\u3400-\u9fff]/.test(cleanSpeech(n)))return false}
    if(el.tagName==='P'&&/[：:]\s*$/.test(el.textContent)&&el.textContent.trim().length<=12){const n=el.nextElementSibling;if(!n||!/[\u3400-\u9fff]/.test(cleanSpeech(n)))return false}  /* a heading like 希臘原文： whose text is not read */
    return /[\u3400-\u9fff]/.test(cleanSpeech(el));
  });
  if(keepPlace&&cur){const k=tts.items.indexOf(cur);tts.i=k>=0?k:Math.min(tts.i,tts.items.length-1)}
};
const curItemCh=()=>{const el=tts.items[tts.i];return el?el.closest('section'):null};
const status=()=>{
  player.classList.remove('speech-error');
  const el=tts.items[tts.i];const ch=el&&el.closest('section')?.querySelector('h2')?.textContent;
  $('tState').textContent=tts.playing?'朗讀中':(tts.on?'已暫停':'語音導讀');
  let extra='';
  if(tts.sleepAt){const m=Math.max(0,Math.ceil((tts.sleepAt-Date.now())/60000));extra='・'+m+' 分鐘後停止'}
  else if(tts.sleepCh)extra='・本章結束後停止';
  $('tNow').textContent=(ch||getBook()?.dataset.name||'')+extra;
  $('tPlayIcon').innerHTML=tts.playing?'<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>':'<path d="M8 5v14l11-7z"/>';
  $('tPlay').setAttribute('aria-label',tts.playing?'暫停':'播放');
};
/* Align the spoken UTF-16 offsets to the display text in document order.
   Exact runs anchor replacements (names, numbers and pronunciation overrides). */
const speechMap=(el,parts)=>{
  const nodes=[],ends=[];
  let display='';
  const dd=el.tagName==='DT'&&el.nextElementSibling;
  for(const block of dd?[el,dd]:[el]){
    const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      if(!node.length||!node.parentElement.getClientRects().length)continue;
      nodes.push(node);display+=node.data;ends.push(display.length);
    }
  }
  const spoken=parts.join(''),n=spoken.length,m=display.length,anchors=[];
  if(spoken===display){
    for(let i=0;i<n;i++)anchors.push([i,i]);
  }else if(n*m<=2000000){
    const rows=Array.from({length:n+1},()=>new Uint32Array(m+1));
    for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--){
      rows[i][j]=spoken[i]===display[j]?1+rows[i+1][j+1]:Math.max(rows[i+1][j],rows[i][j+1]);
    }
    for(let i=0,j=0;i<n&&j<m;){
      if(spoken[i]===display[j]){anchors.push([i++,j++]);continue}
      if(rows[i+1][j]>=rows[i][j+1])i++;else j++;
    }
  }
  const offsets=new Uint32Array(n);
  let i=0,prev=-1;
  for(const [a,b] of [...anchors,[n,m]]){
    const start=Math.min(b,prev+1),span=Math.max(0,b-start);
    for(let k=i;k<a;k++)offsets[k]=Math.min(m-1,start+Math.floor((k-i)*span/Math.max(1,a-i)));
    if(a<n)offsets[a]=b;
    i=a+1;prev=b;
  }
  const range=document.createRange();
  const setPoint=(method,index)=>{
    const k=ends.findIndex(end=>end>index);
    if(k<0)return false;
    range[method](nodes[k],index-(ends[k-1]||0));
    return true;
  };
  const rects=(first,last)=>{
    if(!m||first>=n||!setPoint('setStart',offsets[first]))return [];
    const end=offsets[Math.min(n-1,last)];
    if(end+1===m)range.setEnd(nodes.at(-1),nodes.at(-1).length);
    else if(!setPoint('setEnd',end+1))return [];
    return [...range.getClientRects()].filter(r=>r.width>0&&r.height>0);
  };
  return {el,rects};
};
let handScroll=false,followMap=null,followPart=null,followFrame=0,followScroll=null;
let followMotion=null;
const stopGlide=()=>{
  if(followMotion)cancelAnimationFrame(followMotion.frame);
  followMotion=null;
};
const moveReading=y=>{
  stopGlide();
  const from=scrollY;
  const move=top=>{
    scrollTo({top,behavior:'instant'});
    followScroll=scrollY; // browser rounds/clamps each frame
  };
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){move(y);return}
  const start=performance.now(),duration=210;
  const step=now=>{
    if(handScroll||!tts.on||!tts.follow||!followPart||Math.abs(scrollY-followMotion.last)>2){
      stopGlide();return;
    }
    const t=Math.min(1,Math.max(0,(now-start)/duration));
    move(from+(y-from)*t*(2-t));
    if(t===1)followMotion=null;
    else{followMotion.last=scrollY;followMotion.frame=requestAnimationFrame(step)}
  };
  followMotion={y,last:from,frame:requestAnimationFrame(step)};
};
const returnSpeech=document.createElement('button');
returnSpeech.id='tReturn';
returnSpeech.type='button';
returnSpeech.textContent='回到朗讀處';
returnSpeech.hidden=true;
player.prepend(returnSpeech);
const showReturn=(outside=false)=>{
  returnSpeech.hidden=!(tts.playing&&tts.on&&tts.follow&&handScroll&&outside);
};
const suspendFollow=()=>{if(tts.on&&tts.follow&&followPart){stopGlide();handScroll=true;requestFollow()}};
const followOn=()=>{
  handScroll=false;
  if(!tts.follow){tts.follow=true;put('tts-follow','1');$('tFollow').setAttribute('aria-checked',true)}
  showReturn();
};
const bandOf=()=>{
  const view=window.visualViewport,header=document.querySelector('.topbar').getBoundingClientRect();
  const top=view?.offsetTop||0,bottom=top+(view?.height||innerHeight);
  return {t:Math.max(top,header.bottom)+6,b:Math.min(bottom,player.getBoundingClientRect().top)-6};
};
const keepReading=()=>{
  if(!tts.on||!tts.follow||!followPart)return;
  const {el,start,length}=followPart;
  if(!el.isConnected||el!==tts.items[tts.i])return;
  const g=bandOf(),height=g.b-g.t;
  if(height<20)return;
  const glyph=index=>{
    const active=start+Math.min(length-1,index);
    return followMap.rects(active,active);
  };
  let rects=tts.bound>=0?glyph(tts.bound):followMap.rects(start,start+length-1);
  if(!rects.length)return;
  if(tts.bound<0&&(handScroll||Math.max(...rects.map(r=>r.bottom))-Math.min(...rects.map(r=>r.top))>height)){
    // Estimate position only when a voice emits no boundaries and the part cannot fit.
    // This estimate never changes the playback offset.
    const elapsed=tts.uStart?Date.now()-tts.uStart:0;
    rects=glyph(Math.floor(elapsed*0.0035*(tts.uRate||1)));
    if(!rects.length)return;
  }
  const top=Math.min(...rects.map(r=>r.top)),bottom=Math.max(...rects.map(r=>r.bottom));
  if(handScroll){
    showReturn(top<g.t-6||bottom>g.b+6);
    return;
  }
  // Test the scheduled landing, so each word on a line shares the same motion.
  const room=Math.max(0,height-(bottom-top));
  const line=parseFloat(getComputedStyle(el).lineHeight)||rects[0].height;
  const ahead=Math.min(line,room*.40);
  const shift=followMotion?followMotion.y-scrollY:0;
  if(top-shift>=g.t-1&&bottom-shift<=g.b-ahead+1)return;
  const max=Math.max(0,document.documentElement.scrollHeight-innerHeight);
  const y=Math.max(0,Math.min(max,scrollY+top-g.t-room*.42));
  if(Math.abs(y-scrollY)<1){stopGlide();return}
  if(!followMotion||Math.abs(followMotion.y-y)>1)moveReading(y);
};
const requestFollow=()=>{
  if(followFrame)return;
  followFrame=requestAnimationFrame(()=>{followFrame=0;keepReading()});
};
returnSpeech.addEventListener('click',()=>{followOn();requestFollow()});
$('tFollow').addEventListener('click',()=>{handScroll=false;showReturn();requestFollow()});
for(const event of ['touchmove','wheel']){
  window.addEventListener(event,e=>{
    if(!e.target.closest?.('.player,.sheet,.drawer,.findbar,.recap,.fabs,#fabs'))suspendFollow();
  },{passive:true});
}
window.addEventListener('keydown',e=>{
  if(!e.defaultPrevented&&['ArrowDown','ArrowUp','PageDown','PageUp','Home','End',' '].includes(e.key)&&
     !e.target.closest?.('button,input,select,textarea,[contenteditable]'))suspendFollow();
});
window.addEventListener('scroll',()=>{
  const y=followScroll;followScroll=null;
  if(y!==null&&Math.abs(scrollY-y)<2)return;
  if(tts.playing)suspendFollow();
},{passive:true});
window.addEventListener('resize',requestFollow);
window.visualViewport?.addEventListener('resize',requestFollow);
window.visualViewport?.addEventListener('scroll',requestFollow);
const followResize=new ResizeObserver(entries=>{
  if(entries.some(entry=>entry.target===player)&&tts.on)setPh();
  requestFollow();
});
followResize.observe(player);
setInterval(()=>{if(tts.playing)keepReading()},180);
const highlight=()=>{
  getBook().querySelectorAll('.speaking').forEach(e=>e.classList.remove('speaking'));
  const el=tts.items[tts.i];if(!el)return;
  const hl=el.tagName==='DT'?[el,el.nextElementSibling]:[el];hl.forEach(e=>e&&e.classList.add('speaking'));

};
/* recorded narration: one MP3 per paragraph, played with an <audio> element */
if(window.__fillVoices)window.__fillVoices();
const A=new Audio();A.preload='auto';try{A.preservesPitch=true;A.webkitPreservesPitch=true}catch(e){}
const pre=[];
const ms=()=>{try{if(!('mediaSession' in navigator))return;const el=tts.items[tts.i],sec=el&&el.closest('section'),h=sec&&sec.querySelector('h2');
  navigator.mediaSession.metadata=new MediaMetadata({title:h?h.textContent:'',artist:(getBook().querySelector('h1')||{}).textContent||'',album:'聖人傳記'});
  navigator.mediaSession.playbackState=tts.playing?'playing':'paused'}catch(e){}};
const stopSpeech=()=>{tts.gen++;tts.uStart=0;tts.pre=null;clearTimeout(watch);if(synth)synth.cancel();if(!A.paused)A.pause()};
/* iOS only lets a page speak if the first speak() happens inside a tap: call this at the top of every tap that starts speech */
let unlocked=false;
const unlock=()=>{if(!A.dataset.ok){A.dataset.ok=1;A.src='data:audio/wav;base64,UklGRl4RAABXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YToRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';A.play().catch(()=>{})}if(unlocked||!synth)return;try{const u=new SpeechSynthesisUtterance(' ');u.volume=0;u.rate=2;synth.speak(u);unlocked=true}catch(e){}};
let watch=0;
/* An OS/browser interruption is not a completed sentence. Replay from the last confirmed boundary, or the beginning of this part when none is available. */
const speechError=message=>{
  if(tts.playing){
    if(tts.bound<0)tts.uStart=0;
    pause();
  }
  followPart=null;
  getBook()?.querySelectorAll('.speaking').forEach(el=>el.classList.remove('speaking'));
  player.classList.add('speech-error');
  $('tNow').textContent=message;
  setPh();
};
const interruptedSpeech=()=>{
  if(tts.playing)speechError('朗讀已中斷，已保留進度。點選播放即可繼續。');
};
const noSound=()=>speechError('無法播放。請允許瀏覽器播放聲音，再按播放重試。');
const markItem=el=>{highlight();status();const sec=el.closest('section'),h=sec&&sec.querySelector('h2');
  {const r=getReadable().includes(el)?el:getReadable().find(x=>x===el||!!(el.compareDocumentPosition(x)&Node.DOCUMENT_POSITION_FOLLOWING));
   if(r){const pct=Math.round(Math.min(1,(el.getBoundingClientRect().top+scrollY)/Math.max(1,document.documentElement.scrollHeight-innerHeight))*100);put(posKey(),posOf(r)+'|'+Math.max(1,pct)+'|'+(h?h.textContent:''))}}
  put('listen-'+getBook().dataset.key,sayKey(el)+'^'+snipOf(el)+'|'+(h?h.textContent.replace(/^[一二三四五六七八九十]+、/,''):''))};
const speakPart=()=>{
  if(!tts.playing)return;
  if(tts.sleepAt&&Date.now()>=tts.sleepAt){pause();tts.sleepAt=0;segPick($('tSleep'),'s','0');$('tNow').textContent='定時已到，已停止朗讀';return}
  const el=tts.items[tts.i];
  if(!el){pause();put('listen-'+getBook().dataset.key,'');tts.i=0;$('tNow').textContent='全書朗讀完畢';return}
  if(tts.pi===0){
    if(tts.sleepCh&&tts.startCh&&el.closest('section')!==tts.startCh){pause();tts.sleepCh=false;segPick($('tSleep'),'s','0');$('tNow').textContent='本章已朗讀完畢';return}
    tts.parts=splitParts(cleanSpeech(el));
  }
  const full=tts.parts[tts.pi];
  if(!full){tts.i++;tts.pi=0;tts.off=0;speakPart();return}
  const off=Math.min(tts.off||0,full.length);const text=full.slice(off);
  if(!text.trim()){tts.off=0;tts.pi++;if(tts.pi>=tts.parts.length){tts.i++;tts.pi=0}speakPart();return}
  if(followMap?.el!==el||tts.pi===0&&off===0)followMap=speechMap(el,tts.parts);
  const start=tts.parts.slice(0,tts.pi).reduce((sum,part)=>sum+part.length,0)+off;
  followPart={el,start,length:text.length};
  followResize.disconnect();followResize.observe(player);followResize.observe(el);
  const gen=tts.gen,pre=tts.pre;tts.pre=null;
  /* the sentence after this one in the same paragraph */
  const nextSent=()=>{if(gen!==tts.gen||!tts.playing)return;const prev=tts.parts[tts.pi];tts.uStart=0;tts.off=0;tts.pi++;if(tts.pi>=tts.parts.length){tts.i++;tts.pi=0;const h=/^H[234]$/.test(el.tagName),nx=tts.items[tts.i],q=el.tagName==='BLOCKQUOTE'||(nx&&nx.tagName==='BLOCKQUOTE');later(endsScripture.test(prev)?GAP_SCRIPTURE:h?GAP_HEAD:q?GAP_QUOTE:GAP_PARA)}else if(endsScripture.test(prev))later(GAP_SCRIPTURE);else if(endsName(prev))later(GAP_NAME);else if(GAP_SENT)later(GAP_SENT);else speakPart()};
  const later=d=>setTimeout(()=>{if(gen===tts.gen&&tts.playing)speakPart()},gapMs(d));
  const makeU=(t,i,pi)=>{
    const v=new SpeechSynthesisUtterance(t);const cur=()=>gen===tts.gen&&tts.i===i&&tts.pi===pi&&tts.keep===v;
    v.lang=tts.voice?tts.voice.lang:'zh-TW';if(tts.voice)v.voice=tts.voice;v.rate=tts.rate;v.pitch=tts.pitch;
    v.onstart=()=>{if(cur()){
      clearTimeout(watch);tts.uStart=Date.now();
      if(pi===0)markItem(el);else highlight();
      requestFollow();
    }};
    v.onboundary=e=>{if(cur()&&Number.isInteger(e.charIndex)&&e.charIndex>=0&&e.charIndex<t.length){tts.bound=e.charIndex;requestFollow()}};
    v.onend=()=>{if(cur()){clearTimeout(watch);nextSent()}};
    v.onerror=e=>{
      if(gen!==tts.gen)return;
      if(tts.pre&&tts.pre.u===v){tts.pre.failed=true;return}
      if(!cur())return;
      clearTimeout(watch);
      if(e.error==='not-allowed'){if(tts.bound<0)tts.uStart=0;noSound();return}
      interruptedSpeech();
    };
    return v;
  };
  let u;
  tts.uText=text;tts.bound=-1;tts.uStart=0;tts.uRate=tts.rate;
  if(pre&&!pre.failed&&pre.gen===gen&&pre.i===tts.i&&pre.pi===tts.pi&&!off){u=pre.u;tts.keep=u;tts.uStart=Date.now();highlight();requestFollow()}  /* already waiting in the speech queue */
  else{u=makeU(text,tts.i,tts.pi);tts.keep=u;try{synth.speak(u)}catch{interruptedSpeech();return}}
  if(gen!==tts.gen||!tts.playing)return;
  /* put the next sentence of this paragraph in the queue now, so it follows without a gap */
  if(!GAP_SENT&&!endsScripture.test(tts.parts[tts.pi])&&!endsName(tts.parts[tts.pi])&&tts.pi+1<tts.parts.length&&tts.parts[tts.pi+1].trim()){const u2=makeU(tts.parts[tts.pi+1],tts.i,tts.pi+1);tts.pre={u:u2,gen,i:tts.i,pi:tts.pi+1};try{synth.speak(u2)}catch{tts.pre.failed=true}}
  clearTimeout(watch);watch=setTimeout(()=>{if(gen===tts.gen&&tts.playing&&!tts.uStart)interruptedSpeech()},5000);
};
const restartPart=(delay=150)=>{
  stopSpeech();
  const generation=tts.gen;
  setTimeout(()=>{if(tts.gen===generation)speakPart()},delay);
};
/* Keep the last word boundary when pausing or changing playback settings. */
const rememberSpeechOffset=()=>{
  const t=tts.uText||'';let pos=0;
  if(t&&tts.uStart){
    pos=tts.bound>=0?tts.bound:Math.floor((Date.now()-tts.uStart)/1000*4.2*(tts.uRate||1));
    pos=Math.max(0,Math.min(pos,t.length));
    const head=t.slice(0,pos),m=head.match(/[，、。；：！？「」『』][^，、。；：！？「」『』]*$/);
    const clause=m?head.length-m[0].length+1:0;
    if(pos-clause<=10)pos=clause;            /* near the clause start: begin the clause again */
    else{                                     /* deep in a long clause: begin at a whole word, never mid-word */
      let w=Math.max(clause,pos-2);
      try{const want=w,seg=new Intl.Segmenter('zh-TW',{granularity:'word'});for(const x of seg.segment(t)){if(x.index>want)break;w=x.index}}catch(e){}
      pos=Math.max(clause,w);
    }
  }
  tts.off=(tts.off||0)+pos;
};
const resumePart=()=>{
  if(!tts.playing)return;
  rememberSpeechOffset();
  restartPart(60);
};
let rateT=0;
const liveRate=r=>{tts.rate=r;showRate(r);clearTimeout(rateT);rateT=setTimeout(()=>{if(tts.playing&&Math.abs(tts.rate-(tts.uRate||0))>0.001)resumePart()},350)};
const play=()=>{
  unlock();
  if(!synth){speechError('這個瀏覽器不支援語音朗讀。');return}
  fillVoices();
  if(!tts.voice){speechError(missingVoice);return}
  if(!tts.items.length)buildItems();
  tts.playing=true;
  document.body.classList.add('playing');
  status();restartPart();ms();
};
const pause=()=>{stopGlide();if(tts.playing)rememberSpeechOffset();tts.playing=false;showReturn();stopSpeech();status();ms()};
const startAt=(el)=>{stopGlide();handScroll=false;followPart=null;showReturn();buildItems();let k=tts.items.indexOf(el);if(k<0){k=tts.items.findIndex(x=>x===el||!!(el.compareDocumentPosition(x)&Node.DOCUMENT_POSITION_FOLLOWING));if(k<0)k=0}tts.i=k;tts.pi=0;tts.off=0;if(tts.sleepCh)tts.startCh=curItemCh();play()};
const fromView=()=>{buildItems();const k=tts.items.findIndex(el=>el.getBoundingClientRect().bottom>80);return tts.items[k<0?0:k]};
const setPh=()=>root.style.setProperty('--ph',player.offsetHeight+'px');
/* the player bar shows as soon as a book opens; reading aloud starts only when a button on it is pressed */
const showBar=()=>{if(!getBook()||tts.on)return;player.classList.add('on');document.body.classList.add('barshown');setPh();status()};
const openPlayer=()=>{tts.on=true;player.classList.add('on');document.body.classList.add('playing');setPh();status()};
const closePlayer=()=>{pause();tts.on=false;handScroll=false;followPart=null;followMap=null;showReturn();player.classList.remove('on','open');document.body.classList.remove('barshown');$('tMore').setAttribute('aria-expanded',false);document.body.classList.remove('playing');getBook()&&getBook().querySelectorAll('.speaking').forEach(e=>e.classList.remove('speaking'));tts.items=[]};
const seekTo=el=>{buildItems();let k=tts.items.indexOf(el);if(k<0)k=Math.max(0,tts.items.findIndex(x=>!(x.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING)));tts.i=k;tts.pi=0;tts.off=0;highlight();status()};
const offerListen=()=>{const here=fromView(),s=(get('listen-'+getBook().dataset.key)||'').split('|');let el=null;
  if(s.length===2&&s[0]!==''){const all=[...getBook().querySelectorAll(SAY_SEL)];el=s[0].includes('^')?placeOf(all,s[0],s[1]):(all[+s[0]]||null);if(el&&chOf(el))s[1]=chOf(el).replace(/^[一二三四五六七八九十]+、/,'')}
  if(!el||Math.abs(el.getBoundingClientRect().top)<innerHeight){startAt(el||here);return}
  seekTo(here);$('toastT').textContent='上次聽到「'+s[1]+'」';$('tGo').textContent='繼續上次';$('tNo').textContent='從這裡聽';$('tRecap').hidden=true;
  showToast();
  $('tGo').onclick=()=>{toast.classList.remove('on');startAt(el)};$('tNo').onclick=()=>{toast.classList.remove('on');startAt(here)};$('tX').onclick=()=>toast.classList.remove('on')};
$('openTts').addEventListener('click',()=>{if(!getBook())return;unlock();closeAll();if(!tts.on){openPlayer();offerListen()}else if(tts.playing)pause();else play()});
/* first press on the shown bar: start the voice reader from where the reader is */
player.addEventListener('click',e=>{if(tts.on||!getBook())return;const b=e.target.closest('#tPlay,#tBack,#tFwd');if(!b)return;unlock();closeAll();openPlayer();
  const j=window.__jumpTo,jr=j&&j.getBoundingClientRect(),here=j&&jr.bottom>0&&jr.top<innerHeight*.6?j:fromView();window.__jumpTo=null;
  if(b.id==='tPlay'){e.stopPropagation();startAt(here)}else seekTo(here)},true);
$('tPlay').addEventListener('click',()=>{unlock();if(tts.playing)pause();else{if(!tts.items.length){startAt(fromView());return}play()}});
$('tBack').addEventListener('click',()=>{followOn();if(!tts.items.length)buildItems();tts.i=Math.max(0,tts.i-(tts.pi>0?0:1));tts.pi=0;tts.off=0;if(tts.playing)restartPart();else{highlight();status()}});
$('tFwd').addEventListener('click',()=>{followOn();if(!tts.items.length)buildItems();tts.i=Math.min(tts.items.length-1,tts.i+1);tts.pi=0;tts.off=0;if(tts.playing)restartPart();else{highlight();status()}});
$('tMore').addEventListener('click',()=>{const o=player.classList.toggle('open');$('tMore').setAttribute('aria-expanded',o);setTimeout(setPh,300)});
/* swipe the player bar: up opens the voice settings, down folds them */
{let sx=0,sy=0,t0=0,ok=false;
const setOpen=o=>{player.classList.toggle('open',o);$('tMore').setAttribute('aria-expanded',o);setTimeout(setPh,300)};
player.addEventListener('touchstart',e=>{const t=e.touches[0];sx=t.clientX;sy=t.clientY;t0=Date.now();const pm=scroller(e.target);ok=!(pm&&pm.scrollTop>0)&&!e.target.closest('input,select,textarea')},{passive:true});
/* keep the page behind the player still: only a scrollable box inside the player may scroll */
const scroller=el=>{for(;el&&el!==player;el=el.parentElement){const cs=getComputedStyle(el);if(/(auto|scroll)/.test(cs.overflowY)&&el.scrollHeight>el.clientHeight+1)return el}return null};
player.addEventListener('touchmove',e=>{if(!e.cancelable||e.target.closest('input,select,textarea'))return;const t=e.touches[0],dy=t.clientY-sy;const sc=scroller(e.target);
  if(sc&&((dy>0&&sc.scrollTop>0)||(dy<0&&sc.scrollTop+sc.clientHeight<sc.scrollHeight-1)))return;
  e.preventDefault()},{passive:false});
player.addEventListener('touchend',e=>{if(!ok)return;const t=e.changedTouches[0],dx=t.clientX-sx,dy=t.clientY-sy;
  if(Math.abs(dy)<36||Math.abs(dy)<Math.abs(dx)*1.5||Date.now()-t0>800)return;
  const open=player.classList.contains('open');
  if(dy<0&&!open)setOpen(true);else if(dy>0&&open)setOpen(false)},{passive:true});}
$('tStop').addEventListener('click',closePlayer);
$('tClose').addEventListener('click',closePlayer);
const bodyBlock=target=>{
  if(!getBook()||target.closest('a,button,input,select,textarea,label,.player,.findbar,.drawer,.sheet,.fabs,.toc,.cover'))return null;
  const el=target.closest('.wrap p,.wrap li,.wrap h2,.wrap h3,.wrap h4,.wrap dt,.wrap dd,.wrap blockquote,.wrap .card');
  return el&&getBook().contains(el)?el:null;
};
const bodyTap=(e,el)=>{
  if(!tts.on){tapMenu(e);return}
  if(el)startAt(el.tagName==='DD'?el.previousElementSibling:(el.closest('.card')||el));
};
/* Some touch browsers deliver touch events but no delegated click on a paragraph. */
const readingRoot=$('main');
let paragraphTouch=null;
const pointDistance=(a,b)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
readingRoot.addEventListener('touchstart',e=>{
  const el=bodyBlock(e.target);
  paragraphTouch=el&&e.touches.length===1?{el,point:e.touches[0],time:Date.now()}:null;
},{passive:true});
readingRoot.addEventListener('touchmove',e=>{
  if(paragraphTouch&&(e.touches.length!==1||pointDistance(paragraphTouch.point,e.touches[0])>10))paragraphTouch=null;
},{passive:true});
readingRoot.addEventListener('touchcancel',()=>{paragraphTouch=null},{passive:true});
readingRoot.addEventListener('touchend',e=>{
  const tap=paragraphTouch;
  paragraphTouch=null;
  const point=e.changedTouches[0];
  if(!tap||!point||Date.now()-tap.time>400||pointDistance(tap.point,point)>10||!getBook()?.contains(tap.el))return;
  if(window.getSelection()?.toString().trim())return;
  if(!e.cancelable)return;
  e.preventDefault();
  bodyTap({target:e.target,clientX:point.clientX,clientY:point.clientY},tap.el);
},{passive:false});
document.addEventListener('click',e=>{
  if(e.target.closest('.startlisten')){
    unlock();openPlayer();buildItems();tts.i=0;tts.pi=0;tts.off=0;followOn();play();return;
  }
  if(!getBook()||e.target.closest('#tapPop,#noteBox'))return;
  bodyTap(e,bodyBlock(e.target));
});
setInterval(()=>{if(tts.playing&&tts.sleepAt)status()},20000);
document.addEventListener('visibilitychange',()=>{
   if(!tts.playing||!synth)return;
   if(synth.paused){try{synth.resume()}catch{interruptedSpeech()}}
   if(!document.hidden&&tts.uStart&&!synth.speaking&&!synth.pending)interruptedSpeech();
 });
addEventListener('resize',()=>{if(tts.on)setPh()});
if(!synth){$('tNote').textContent='這個瀏覽器不支援語音朗讀。請改用手機內建的 Safari 或 Chrome 打開本頁。'}

/* ================= recap: what have I read so far? ================= */
let sampleFn=null;
(async()=>{try{if(window.claude&&typeof window.claude.use==='function'){sampleFn=await window.claude.use('sample')}}catch(e){sampleFn=null}})();
const recapData=b=>{if(!b._recap){try{b._recap=JSON.parse(b.querySelector('.recapdata').textContent)}catch(e){b._recap={}}}return b._recap};
const before=(a,b)=>!!(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING);
let recapCtx=null;
const openRecap=(el,fromSaved,trigger)=>{
  if(!getBook())return;
  if(!el)el=anchor()[0]||getBook().querySelector('.wrap h2');
  const data=recapData(getBook());
  const secs=[...getBook().querySelectorAll('.wrap section[id]')];
  let cur=el.closest('section[id]')||secs[secs.length-1];
  const ci=secs.indexOf(cur);
  const done=secs.slice(0,Math.max(0,ci));
  const curTitle=cur.querySelector('h2').textContent;
  const passedSubs=[...cur.querySelectorAll('h3')].filter(h=>h===el||before(h,el));
  const s=(get(posKey())||'').split('|');
  const pct=fromSaved&&s.length===3?s[1]:Math.round(Math.min(1,scrollY/Math.max(1,document.documentElement.scrollHeight-innerHeight))*100);
  let html='<p class="rwhere">'+(fromSaved?'你上次讀到':'你目前讀到')+'《'+esc(getBook().dataset.name)+'》的 <b>'+esc(curTitle)+'</b>（約 '+pct+'%）。以下是前面內容的重點。</p>';
  html+='<div id="rAiOut"></div>';
  const doneWith=done.filter(sec=>data[sec.id]);
  if(doneWith.length){
    html+='<span class="rlabel">已讀完的章節</span>';
    doneWith.forEach(sec=>{html+='<h3>'+esc(sec.querySelector('h2').textContent)+'</h3><p>'+esc(data[sec.id])+'</p>'});
  }else{
    html+='<span class="rlabel">你才剛開始</span><p>你還在讀第一章，前面還沒有讀完的章節。這本書的主角是：'+esc(document.querySelector('.bookcard[data-key="'+getBook().dataset.key+'"] .btext>span')?.textContent||getBook().dataset.name)+'</p>';
  }
  html+='<span class="rlabel">目前這一章</span><h3>'+esc(curTitle)+'</h3>';
  if(passedSubs.length){html+='<p>你已經讀到這些小節：</p><ul class="rsubs">'+passedSubs.map(h=>'<li>'+esc(h.textContent)+'</li>').join('')+'</ul>'}
  else html+='<p>你剛開始讀這一章。</p>';
  $('rBody').innerHTML=html;$('rBody').scrollTop=0;
  $('rGo').textContent=fromSaved?'繼續閱讀':'回到閱讀';
  $('rAi').hidden=!sampleFn;$('rAi').disabled=false;$('rAi').textContent='用 AI 把前面的內容整理成一段話';
  $('rSpeak').textContent='朗讀提要';
  recapCtx={el,fromSaved,done:doneWith,cur,passedSubs,curTitle};
  openRecapPanel(trigger);
};
$('rClose').addEventListener('click',()=>closeRecapPanel());
$('rGo').addEventListener('click',()=>{const c=recapCtx;closeRecapPanel(false);if(c&&c.fromSaved)setTimeout(()=>c.el.scrollIntoView({block:'start',behavior:glide}),150)});
$('dRecap').addEventListener('click',e=>openRecap(null,false,e.currentTarget));
/* read the recap aloud with the same voice settings as the reader */
$('rSpeak').addEventListener('click',()=>{
  if(!synth){$('rSpeak').textContent='此瀏覽器無法朗讀';return}
  if(window.__recapSpeaking){synth.cancel();window.__recapSpeaking=false;$('rSpeak').textContent='朗讀提要';return}
  fillVoices();if(!tts.voice){$('rSpeak').textContent='未找到中文語音，點此重試';return}
  unlock();
  if(tts.playing)pause();
  const parts=[];$('rBody').querySelectorAll('.rwhere,#rAiOut .rai,h3,p,li').forEach(e=>{const t=e.classList.contains('rai')?e.firstChild.textContent:e.textContent;if(t.trim())parts.push(...splitParts(sayFix(t.trim())))});
  let k=0;window.__recapSpeaking=true;$('rSpeak').textContent='停止朗讀';
  const go=()=>{if(!window.__recapSpeaking)return;if(k>=parts.length){window.__recapSpeaking=false;$('rSpeak').textContent='朗讀提要';return}
    const u=new SpeechSynthesisUtterance(parts[k++]);u.lang=tts.voice?tts.voice.lang:'zh-TW';if(tts.voice)u.voice=tts.voice;u.rate=tts.rate;u.pitch=tts.pitch;
    u.onend=()=>{
      if(window.__recapU!==u)return;
      if(k<parts.length&&endsScripture.test(parts[k-1]))setTimeout(()=>{if(window.__recapU===u)go()},GAP_SCRIPTURE);
      else go();
    };u.onerror=()=>{if(window.__recapU!==u||!window.__recapSpeaking)return;window.__recapSpeaking=false;$('rSpeak').textContent='無法播放語音，點此重試'};window.__recapU=u;try{synth.speak(u)}catch{u.onerror()}};
  synth.cancel();setTimeout(go,150);
});
/* optional: Claude rewrites the recap as one paragraph (only for viewers signed in to Claude) */
$('rAi').addEventListener('click',async()=>{
  if(!sampleFn||!recapCtx)return;
  const c=recapCtx,btn=$('rAi'),out=$('rAiOut');
  const doneText=c.done.map(sec=>'【'+sec.querySelector('h2').textContent+'】'+recapData(getBook())[sec.id]).join('\n');
  let partial='';
  for(const el of c.cur.querySelectorAll('p,li,h3,h4,dt,dd,blockquote')){if(!(el===c.el||before(el,c.el)))break;partial+=el.textContent.trim()+'\n';if(partial.length>3500)break}
  const prompt='你是天主教聖人傳記的閱讀助理。請只用繁體中文，為一位暫時忘了前面內容的讀者，寫一段約 180 到 250 字的「前情提要」，幫助他接著讀下去。\n要求：只根據下面提供的內容，不可加入任何沒有提到的事實、人名或日期；語氣平實溫和；不要使用條列或標題；最後一句點出讀者接下來正要讀的部分。\n\n書名：'+getBook().dataset.name+'\n\n已讀完章節的摘要：\n'+(doneText||'（尚未讀完任何一章）')+'\n\n目前章節「'+c.curTitle+'」中已讀到的原文：\n'+(partial||'（剛開始讀這一章）');
  btn.disabled=true;btn.textContent='AI 整理中…';
  out.innerHTML='<span class="rlabel">AI 整理的前情提要</span><div class="rai">思考中…<small>由 Claude 依本書內容即時整理，僅供參考。</small></div>';
  const box=out.querySelector('.rai');
  const setText=t=>{box.firstChild.textContent=t};
  try{
    const r=await sampleFn(prompt,{modelTier:'quick',onText:({text})=>setText(text)});
    setText(r.text||'');btn.textContent='重新整理一次';btn.disabled=false;
  }catch(e){
    const code=e&&e.code;
    if(code==='not_granted'){out.innerHTML='';btn.hidden=true;return}
    setText(code==='rate_limited'?'使用次數暫時太多，請稍後再試。':'暫時無法使用 AI 整理，請稍後再試。');btn.textContent='再試一次';btn.disabled=false;
  }
});

/* original-language details: hidden unless the reader turns them on (speech still reads what can be read) */
const prepareAdvanced=bk=>bk.querySelectorAll('.wrap p.label').forEach(p=>{if(!/原文|拼音|近似發音|直譯|重要詞語/.test(p.textContent))return;p.classList.add('adv');let n=p.nextElementSibling;while(n&&n.matches('blockquote,ul,ol,dl,.cards')){n.classList.add('adv');n=n.nextElementSibling}});

try{if('mediaSession' in navigator){const M=navigator.mediaSession;M.setActionHandler('play',()=>play());M.setActionHandler('pause',()=>pause());M.setActionHandler('nexttrack',()=>$('tFwd').click());M.setActionHandler('previoustrack',()=>$('tBack').click())}}catch(e){}

/* ---- tap a paragraph: listen / highlight / note / copy ---- */
const TAPSEL='.wrap p,.wrap li,.wrap h2,.wrap h3,.wrap h4,.wrap dt,.wrap dd,.wrap blockquote,.wrap .card';
const pid=el=>{const legacy=el.dataset.noteKey||(el.closest('#book-dominic-silos')&&el.dataset.dominicNoteKey);if(legacy)return legacy;let h=5381;const t=el.textContent.trim();for(let i=0;i<t.length;i++)h=(h*33+t.charCodeAt(i))|0;return (h>>>0).toString(36)};
const marksOf=k=>{try{return JSON.parse(get('marks-'+k)||'{}')}catch(e){return{}}};
const saveMarks=(k,m)=>put('marks-'+k,JSON.stringify(m));
const paint=el=>{const bk=el.closest('.book');if(!bk)return;const m=marksOf(bk.dataset.key)[pid(el)]||{};el.classList.toggle('hl',!!m.h);el.classList.toggle('hasnote',!!m.n)};
const prepareBook=bk=>{prepareAdvanced(bk);const m=marksOf(bk.dataset.key);if(!Object.keys(m).length)return;bk.querySelectorAll(TAPSEL).forEach(el=>{if(m[pid(el)])paint(el)})};
const IC={
 say:'<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
 hl:'<path d="M4 20h16"/><path d="M14.5 4.5l5 5L10 19H5v-5z"/>',
 note:'<path d="M5 4h14v12l-4 4H5z"/><path d="M15 20v-4h4"/><path d="M8 9h8M8 12.5h5"/>',
 copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'};
const svg=d=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>';
const pop=document.createElement('div');pop.id='tapPop';pop.hidden=true;document.body.appendChild(pop);
let popEl=null;
const hidePop=()=>{pop.hidden=true;if(popEl)popEl.classList.remove('tapsel');popEl=null};
const tapMenu=e=>{
  if(!pop.hidden){hidePop();return}
  if(e.target.closest('a,button,input,select,label,.player,.findbar,.drawer,.sheet,.fabs,.toc,.cover,.recap'))return;
  const sel=getSelection&&getSelection();if(sel&&String(sel).trim())return;
  let el=e.target.closest(TAPSEL);if(!el||!getBook().contains(el))return;
  if(el.tagName==='DD')el=el.previousElementSibling||el;el=el.closest('.card')||el;
  popEl=el;el.classList.add('tapsel');
  const m=marksOf(getBook().dataset.key)[pid(el)]||{};
  pop.innerHTML=(m.n?'<div class="pnote">'+esc(m.n)+'</div>':'')+'<div class="prow">'+
   '<button data-a="say">'+svg(IC.say)+'<span>聆聽</span></button>'+
   '<button data-a="hl">'+svg(IC.hl)+'<span>'+(m.h?'取消劃線':'劃線')+'</span></button>'+
   '<button data-a="note">'+svg(IC.note)+'<span>'+(m.n?'編輯筆記':'筆記')+'</span></button>'+
   '<button data-a="copy">'+svg(IC.copy)+'<span>複製</span></button></div>';
  pop.hidden=false;
  const r=el.getBoundingClientRect(),ph=pop.offsetHeight,pw=pop.offsetWidth,top0=64;
  let y=r.top-ph-8;if(y<top0)y=Math.min(r.bottom+8,innerHeight-ph-12);if(y<top0)y=Math.max(top0,e.clientY+14);
  let x=Math.min(Math.max(8,e.clientX-pw/2),innerWidth-pw-8);
  pop.style.top=y+'px';pop.style.left=x+'px';
};
const noteBox=document.createElement('div');noteBox.id='noteBox';noteBox.hidden=true;
noteBox.innerHTML='<div class="nbin"><div class="nbq" id="nbQ"></div><textarea id="nbT" rows="4" placeholder="寫下你的想法…"></textarea><div class="nbbtn"><button id="nbDel">刪除筆記</button><span></span><button id="nbCancel">取消</button><button id="nbSave" class="pri">儲存</button></div></div>';
document.body.appendChild(noteBox);
let noteEl=null;
const closeNote=()=>{noteBox.hidden=true;noteEl=null};
const setMark=(el,f)=>{const k=getBook().dataset.key,m=marksOf(k),id=pid(el),o=m[id]||{};f(o);if(!o.h&&!o.n)delete m[id];else m[id]=o;saveMarks(k,m);paint(el)};
pop.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;const el=popEl,a=b.dataset.a;hidePop();if(!el)return;
  if(a==='say'){unlock();openPlayer();const t=el.closest('.card')||el;let s=t;buildItems();if(!tts.items.includes(s)){s=tts.items.find(x=>!(x.compareDocumentPosition(t)&Node.DOCUMENT_POSITION_FOLLOWING)&&x!==t)||t}startAt(s)}
  else if(a==='hl')setMark(el,o=>{o.h=o.h?0:1});
  else if(a==='note'){noteEl=el;const m=marksOf(getBook().dataset.key)[pid(el)]||{};$('nbQ').textContent=el.textContent.trim().slice(0,80)+(el.textContent.trim().length>80?'…':'');$('nbT').value=m.n||'';$('nbDel').hidden=!m.n;noteBox.hidden=false;setTimeout(()=>$('nbT').focus(),50)}
  else if(a==='copy'){const t=el.textContent.trim();const done=()=>{tapToast('已複製')};if(navigator.clipboard)navigator.clipboard.writeText(t).then(done,()=>{});else{const ta=document.createElement('textarea');ta.value=t;document.body.appendChild(ta);ta.select();try{document.execCommand('copy');done()}catch(_){}ta.remove()}}
});
$('nbSave').addEventListener('click',()=>{if(noteEl){const v=$('nbT').value.trim();setMark(noteEl,o=>{o.n=v})}closeNote()});
$('nbDel').addEventListener('click',()=>{if(noteEl)setMark(noteEl,o=>{o.n=''});closeNote()});
$('nbCancel').addEventListener('click',closeNote);
noteBox.addEventListener('click',e=>{if(e.target===noteBox)closeNote()});
addEventListener('scroll',()=>{if(!pop.hidden)hidePop()},{passive:true});
addEventListener('hashchange',()=>{hidePop();closeNote()});
const tapToast=t=>{let d=$('tapToast');if(!d){d=document.createElement('div');d.id='tapToast';document.body.appendChild(d)}d.textContent=t;d.classList.add('on');clearTimeout(d._t);d._t=setTimeout(()=>d.classList.remove('on'),1400)};

const followAfterReflow=()=>{
  if(!tts.playing||!tts.follow||handScroll||!followPart)return false;
  requestFollow();
  return true;
};
return {prepareBook,showBar,openRecap,close:()=>{if(tts.on)closePlayer()},playing:()=>tts.playing,followAfterReflow};
}
