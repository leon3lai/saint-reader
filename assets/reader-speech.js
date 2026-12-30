export function createSpeechText(getBookKey,pronounce){
/* how text is spoken: numbers, years, scripture references, symbols and foreign words are turned into words the voice reads naturally (the page itself is unchanged) */
/* A Chinese name followed by a Latin-script gloss is read with its gloss. */
const sayFix=(()=>{
  const HAN=/[\u3400-\u9fff]/,D='零一二三四五六七八九';
  const FL='A-Za-z\\u00C0-\\u024F\\u0300-\\u036F\\u0370-\\u03FF\\u1E00-\\u1FFF\\u0590-\\u05FF';
  const reF=new RegExp('['+FL+'][\\s'+FL+'\'’.\\-:&]*['+FL+'.]','g'),hasF=new RegExp('['+FL+']{2}');
  const noF=s=>s.replace(reF,m=>m.replace(/[.\s]/g,'').length>=2?' ':m);
  const cn4=n=>{if(n<10)return D[n];if(n<20)return '十'+(n%10?D[n%10]:'');const u=['千','百','十',''];let s='',z=false,st=false;
    String(n).padStart(4,'0').split('').forEach((c,i)=>{const d=+c;if(!d){if(st)z=true;return}if(z){s+='零';z=false}s+=D[d]+u[i];st=true});return s};
  const cn=n=>n<1e4?cn4(n):cn4(Math.floor(n/1e4))+'萬'+(n%1e4?(n%1e4<1000?'零':'')+cn4(n%1e4):'');
  const yr=s=>s.split('').map(c=>D[+c]).join(''),yearNum=s=>cn(+s); /* 小數逐位讀；年份按數量讀法 */
  const BK={'瑪':'瑪竇福音','谷':'馬爾谷福音','路':'路加福音','若':'若望福音','宗':'宗徒大事錄','羅':'羅馬書','格前':'格林多前書','格後':'格林多後書','迦':'迦拉達書','弗':'厄弗所書','斐':'斐理伯書','哥':'哥羅森書','得前':'得撒洛尼前書','弟前':'弟茂德前書','弟後':'弟茂德後書','希':'希伯來書','雅':'雅各伯書','伯前':'伯多祿前書','若一':'若望一書','默':'若望默示錄','詠':'聖詠','箴':'箴言','依':'依撒意亞','耶':'耶肋米亞','創':'創世紀','出':'出谷紀','智':'智慧篇','德':'德訓篇','約':'約伯傳'};
  const DASH='[－–—~～\\-]';
  return (t,bookKey=getBookKey(),readNames=false)=>{
    if(!t)return t;
    t=t.replace(/https?:\/\/\S+/g,'').replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xFEE0)).replace(/[：:]\s*(?=\d+[：:]\d)/g,'：');
    const hadF=hasF.test(t);
    const glosses=[];
    if(readNames){
      t=t.replace(new RegExp(NAME_GLOSS,'gu'),(_,name,gloss)=>{
        glosses.push(gloss);
        return name+String.fromCodePoint(0xF0000+glosses.length-1);
      });
    }
    /* a foreign word glossed in brackets, 名字 Lucia 與 lux（光明）: only the gloss is read */
    t=t.replace(new RegExp('['+FL+'][\\s'+FL+'\'’.\\-]*\\s*[（(]([^（()）]*)[)）]','g'),(m,inner)=>HAN.test(inner)&&!hasF.test(inner)?'「'+inner.trim()+'」':m);
    /* bracketed notes: foreign names in brackets are dropped; the rest is read as an aside between commas */
    t=t.replace(/[（(]([^（()）]*)[)）]/g,(m,inner)=>{
      let s=inner;if(hasF.test(s))s=noF(s);
      s=s.replace(/^[\s，、,;；:：]+|[\s，、,;；:：]+$/g,'');
      if(!s||(!HAN.test(s)&&!/\d/.test(s)))return '';
      if(hasF.test(inner)&&(/^(的|源自|也稱|又稱|或|和|即|原文)/.test(s)||/^[\u3400-\u9fff]{0,4}文$/.test(s)))return '';
      return '，'+s+'，'});
    /* foreign words in running text: a short clause left with only a label (德文名為、拉丁文) is dropped */
    if(hasF.test(t))t=t.split(/([，。；：！？、])/).map((c,i)=>{if(i%2||!hasF.test(c))return c;const s=noF(c).trim();const h=(s.match(/[\u3400-\u9fff]/g)||[]).length;
      return (!h||(h<=6&&/(名為|名叫|稱為|稱作|叫作|叫|原文|寫作|文|和|與|或|即|為)$/.test(s)))?'':s}).join('');
    /* scripture references: 路 12:11–12 → 路加福音十二章十一到十二節 */
    t=t.replace(/(^|[^\u3400-\u9fff])(格前|格後|得前|弟前|弟後|伯前|若一|[瑪谷路若宗羅迦弗斐哥希雅默詠箴依耶創出智德約])\s*(?=\d+[:：]\d)/g,(m,a,b)=>a+'《'+BK[b]+'》');
    t=t.replace(/(\d+)[:：](\d+)(?:\s*[－–—~～\-]\s*(\d+))?/g,(m,c,v,w)=>cn(+c)+'章'+cn(+v)+(w?'到'+cn(+w):'')+'節');
    /* years: 931－950年 → 九三一年到九五零年; 1597年 → 一五九七年 */
    t=t.replace(new RegExp('(\\d{3,4})\\s*年?\\s*(?:'+DASH+'|至|到)\\s*(\\d{3,4})\\s*年','g'),(m,a,b)=>yearNum(a)+'年到'+yearNum(b)+'年');
    t=t.replace(/(\d{3,4})(?=\s*年)/g,(m,a)=>yearNum(a));
    t=t.replace(/(^|[^\d.])(1\d{3}|20\d{2})(?![\d.%])/g,(m,a,b)=>a+yearNum(b));
    /* other numbers */
    t=t.replace(new RegExp('(\\d+)\\s*'+DASH+'\\s*(\\d+)','g'),'$1到$2');
    t=t.replace(/(\d+)\s*[%％]/g,(m,a)=>'百分之'+cn(+a));
    t=t.replace(/(\d+)\.(\d+)/g,(m,a,b)=>cn(+a)+'點'+yr(b));
    t=t.replace(/\d+/g,(m,o,s)=>(m==='2'&&/^[位個人次天名座本種隻件條歲年週周倍]/.test(s.slice(o+1)))?'兩':cn(+m));
    /* symbols */
    t=t.replace(/\s*[｜|]\s*/g,'，').replace(/[·・‧•]/g,'').replace(/\s*(——|—|──)\s*/g,'，').replace(/([\u3400-\u9fff])\s*[－–\-]\s*(?=[\u3400-\u9fff])/g,'$1')
      .replace(/\s*[／/]\s*/g,'或').replace(/\s*[＆&]\s*/g,'和').replace(/[～~※＊*#＃]/g,'').replace(/(?<=[\u3400-\u9fff])[．.](?=[\u3400-\u9fff])/g,'');
    /* tidy up */
    t=t.replace(/《\s*》|「\s*」|『\s*』|“\s*”/g,'').replace(/([\u3400-\u9fff，。、：；！？「」『』《》])\s+/g,'$1').replace(/\s+(?=[\u3400-\u9fff，。、：；！？「」『』《》])/g,'')
      .replace(/[，、]+(?=[，、。：；！？」』》）])/g,'').replace(/([「『《：；])[，、]+/g,'$1').replace(/[：；]+(?=[。！？])/g,'').replace(/，{2,}/g,'，')
      .replace(/^[\s，、：；。]+/,'').replace(/[，、]+$/,'').replace(/\s{2,}/g,' ').trim();
    t=t.replace(/([！？])[。．]+/g,'$1');
    t=pronounce?.(t,bookKey)??t;
    if(hadF&&/^[\u3400-\u9fff]{0,6}[：:]?$/.test(t))return '';
    return glosses.length?t.replace(/[\u{F0000}-\u{FFFFD}]/gu,marker=>{
      const index=marker.codePointAt(0)-0xF0000;
      return glosses[index]?'（'+glosses[index]+'）':marker;
    }):t;
  };
})();
/* what is read: the text blocks of the book in order */
const speechText=el=>el.dataset.say||el.textContent;
const cleanSpeech=(el)=>{
  /* data-say is the optional speech-only text of this specific block. */
  const narrate=t=>sayFix(t,getBookKey(),true);
  if(el.classList.contains('card')){
    if(el.dataset.say)return narrate(el.dataset.say);
    const C=/[\u3400-\u9fff]/,b=el.querySelector('b'),bt=b?speechText(b).trim():'';
    const parts=[...el.querySelectorAll('p')].map(p=>{
      if(p.dataset.say)return p.dataset.say;
      const k=p.querySelector('span'),v=p.textContent.slice(k?k.textContent.length:0).trim();
      return C.test(v)?(k?speechText(k).trim()+'：':'')+v:''
    }).filter(Boolean);
    if(C.test(bt))parts.unshift(bt);
    return narrate(parts.join('，'));
  }
  let t=speechText(el);
  if(/^H[234]$/.test(el.tagName))t=t.replace(/^\s*\d+(\.\d+)*\.?\s*/,'').replace(/^[一二三四五六七八九十]+、/,'').replace(/[。：]?\s*$/,'。');
  if(el.tagName==='DT'){
    const dd=el.nextElementSibling;
    if(dd)t+='：'+speechText(dd).trim();
  }
  t=narrate(t.replace(/開啟來源網頁/g,'').replace(/\s+/g,' ').trim());
  if(el.classList.contains('label'))t=t.replace(/[《》]/g,'').replace(/[：:]?$/,'：');
  return t;
};
return {sayFix,cleanSpeech};
}

const NAME_GLOSS = String.raw`([\p{Script=Han}]{2,12})[（(]([\p{Script=Latin}][\p{Script=Latin}\p{M} .’'\-]{0,60})[)）]`;
const MAXP=60;
/* pauses between pieces (ms) */
const GAP_SENT=0;     /* between sentences in one paragraph (0 = next sentence is queued, no gap) */
const GAP_PARA=200;   /* between paragraphs */
const GAP_HEAD=500;   /* after a chapter heading */
const GAP_QUOTE=300;  /* before and after a scripture quote */
const GAP_NAME=150;   /* after a Chinese personal name followed by its English name */
const gapMs=ms=>ms;
const endingName=new RegExp(NAME_GLOSS+String.raw`[，、：:,。！？；!?;…」』”’)]*\s*$`,'u');
const endsName=t=>endingName.test(t);
/* Pause after spoken chapter and verse numbers, including verse ranges.
   Split before short sentences are joined and never queue across this boundary. */
const GAP_SCRIPTURE=500;
const scriptureEnd=/第?[零〇一二兩三四五六七八九十百千]+章第?[零〇一二兩三四五六七八九十百千]+(?:[到至][零〇一二兩三四五六七八九十百千]+)?節[，、：:,。！？；!?;…」』”’）)]*\s*/;
const endsScripture=new RegExp(scriptureEnd.source+'$');
const splitParts=t=>{
  const parts=[];
  let start=0;
  for(const match of t.matchAll(new RegExp(scriptureEnd.source,'g'))){
    const end=match.index+match[0].length;
    parts.push(...splitSpeechBlock(t.slice(start,end)));
    start=end;
  }
  if(start<t.length)parts.push(...splitSpeechBlock(t.slice(start)));
  return parts;
};
const splitSpeechBlock=t=>{
  /* one sentence per piece; split after Chinese personal names followed by English names */
  const out=[],nameRe=new RegExp(NAME_GLOSS,'gu');
  for(const sentence of (t.match(/[^。！？；!?;…\n]+[。！？；!?;…」』”’）)]*|[。！？；!?;…」』”’）)]+/g)||[])){
    if(!sentence.trim())continue;
    const segments=[];let last=0;
    for(const m of sentence.matchAll(nameRe)){const end=m.index+m[0].length;segments.push(sentence.slice(last,end));last=end}
    segments.push(sentence.slice(last));
    for(const part of segments){
      if(!part)continue;
      if(part.length<=MAXP){out.push(part);continue}
      const name=part.match(endingName);
      const spoken=name?part.slice(0,name.index):part;
      let buf='';
      for(let c of (spoken.match(/[^，、：:,]+[，、：:,]*|[，、：:,]+/g)||[spoken])){
        if((buf+c).length>MAXP&&buf){out.push(buf);buf=''}
        while(c.length>MAXP&&!buf){out.push(c.slice(0,MAXP));c=c.slice(MAXP)}
        buf+=c;
      }
      if(buf.trim())out.push(buf);
      if(name)out.push(name[0]);
    }
  }
  /* a lone closing mark or very short tail joins the sentence before it */
  const res=[];for(const x of out){if(res.length&&!/[\u3400-\u9fff0-9]/.test(x))res[res.length-1]+=x;else res.push(x)}
  /* short sentences are spoken together, but preserve a pause after an English personal-name gloss */
  const joined=[];let acc='';
  for(const x of res){
    if(acc&&(acc+x).length>MAXP){joined.push(acc);acc=x}else acc+=x;
    if(endsName(x)){if(acc.trim())joined.push(acc);acc=''}
  }
  if(acc.trim())joined.push(acc);
  return joined;
};
export {splitParts,endsName,endsScripture,GAP_SENT,GAP_PARA,GAP_HEAD,GAP_QUOTE,GAP_NAME,GAP_SCRIPTURE,gapMs};
