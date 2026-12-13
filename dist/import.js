"use strict";
// Link and saved-page import. Fills the article and source details from a web page, then cuts with the
// selected method. Paywalled or bot-protected pages are reported, never bypassed: save the page from
// your browser instead. Dead links use the Wayback Machine (see server/fetch-handler.js).
(()=>{
const MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
const clean=s=>String(s||"").replace(/\s+/g," ").trim();
function fmtDate(s){
  s=clean(s);if(!s)return "";
  let m=s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);if(m)return MONTHS[+m[2]-1]+" "+(+m[3])+", "+m[1];
  m=s.match(/^(\d{4})[-/](\d{1,2})$/);if(m)return MONTHS[+m[2]-1]+" "+m[1];
  return s.length<40?s:"";
}
function jsonLd(doc){
  const out=[];
  doc.querySelectorAll('script[type="application/ld+json"]').forEach(el=>{
    try{const walk=v=>{if(Array.isArray(v))v.forEach(walk);else if(v&&typeof v==="object"){if(v["@graph"])walk(v["@graph"]);out.push(v)}};walk(JSON.parse(el.textContent))}catch{}
  });
  return out.find(o=>/Article|Posting|Report|Scholarly/i.test([].concat(o["@type"]||"").join(" ")))||{};
}
const names=v=>[].concat(v||[]).map(a=>typeof a==="string"?a:a&&(a.name||[a.givenName,a.familyName].filter(Boolean).join(" "))).map(clean).filter(n=>n&&!/^https?:/i.test(n)&&n.length<80);
const joinNames=l=>{const u=[...new Set(l)];return u.length<=2?u.join(" and "):u.slice(0,-1).join(", ")+" and "+u.at(-1)};
const host=u=>{try{return new URL(u).hostname.replace(/^www\./,"")}catch{return ""}};
function readSource(doc,pageUrl,art){
  const meta=n=>clean(doc.querySelector('meta[name="'+n+'" i],meta[property="'+n+'" i],meta[itemprop="'+n+'" i]')?.getAttribute("content"));
  const metas=n=>[...doc.querySelectorAll('meta[name="'+n+'" i],meta[property="'+n+'" i]')].map(e=>clean(e.getAttribute("content"))).filter(Boolean);
  const ld=jsonLd(doc),s={};
  let authors=metas("citation_author").map(a=>/^[^,]+,\s*[^,]+$/.test(a)?a.split(/,\s*/).reverse().join(" "):a);
  if(!authors.length)authors=names(ld.author);
  if(!authors.length)authors=[meta("author"),meta("parsely-author"),meta("dc.creator")].filter(a=>a&&!/^https?:/i.test(a));
  if(!authors.length){const b=doc.querySelector('[rel="author"],[itemprop="author"] [itemprop="name"],[itemprop="author"],.byline__name,.author-name,.byline');if(b)authors=[clean(b.textContent).replace(/^by\s+/i,"")].filter(a=>a.length<80)}
  if(!authors.length&&art?.byline)authors=[clean(art.byline).replace(/^by\s+/i,"")];
  if(authors.length)s.author=joinNames(authors);
  const time=doc.querySelector("time[datetime]");
  s.date=fmtDate(meta("citation_publication_date")||meta("citation_date")||meta("citation_online_date")||ld.datePublished||meta("article:published_time")||meta("parsely-pub-date")||meta("dc.date")||time?.getAttribute("datetime")||art?.publishedTime);
  const pub=meta("citation_journal_title")||meta("citation_conference_title")||clean(ld.publisher?.name||(typeof ld.publisher==="string"?ld.publisher:""))||clean(ld.isPartOf?.name)||meta("og:site_name")||clean(art?.siteName);
  s.publication=pub||host(pageUrl);
  let title=meta("citation_title")||clean(ld.headline)||meta("og:title")||clean(art?.title)||clean(doc.title);
  if(pub)title=title.replace(new RegExp("\\s*[|\\-–—]\\s*"+pub.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\s*$","i"),"");
  s.title=title;
  const fp=meta("citation_firstpage"),lp=meta("citation_lastpage");if(fp)s.pages=lp&&lp!==fp?fp+"–"+lp:fp;
  let canon=doc.querySelector('link[rel="canonical"]')?.getAttribute("href")||meta("og:url")||meta("citation_public_url")||"";
  try{canon=canon?new URL(canon,pageUrl||undefined).href:""}catch{canon=""}
  // A canonical URL on another site (syndication, AMP hosts) is not the page you read.
  s.url=canon&&pageUrl&&host(canon)===host(pageUrl)?canon:pageUrl||canon;
  return s;
}
function paragraphs(container){
  const out=[];
  container.querySelectorAll("p,blockquote,li,pre").forEach(el=>{
    if(el.tagName!=="LI"&&el.closest("li"))return;
    if((el.tagName==="LI"||el.tagName==="BLOCKQUOTE")&&el.querySelector("p"))return;
    const t=clean(el.textContent);
    if(!t||el.tagName==="LI"&&t.length<40)return;
    if(t.length<120&&/^(?:advertisement|share this|sign up|subscribe|related:|read more)/i.test(t))return;
    out.push(t);
  });
  return out;
}
function extract(html,pageUrl){
  const doc=new DOMParser().parseFromString(String(html||""),"text/html");
  let art=null;
  try{if(typeof Readability==="function")art=new Readability(doc.cloneNode(true),{charThreshold:200}).parse()}catch{art=null}
  const source=readSource(doc,pageUrl,art);
  let paras=art?.content?paragraphs(new DOMParser().parseFromString(art.content,"text/html").body):[];
  if(paras.join(" ").split(/\s+/).length<60){
    doc.querySelectorAll("script,style,nav,header,footer,aside,form,noscript,figure,figcaption").forEach(e=>e.remove());
    const alt=[...doc.querySelectorAll("p")].map(p=>clean(p.textContent)).filter(t=>t.length>60);
    if(alt.join(" ").length>paras.join(" ").length)paras=alt;
  }
  return {text:paras.join("\n\n"),source};
}
// Matches the "Author, credentials, date, publication, URL" order the source field asks for.
function sourceLine(s,extra={}){
  const lead=s.author||s.publication;
  return [lead,s.date||"n.d.",s.author?s.publication:"",s.title?"“"+s.title.replace(/^[“"]|[”"]$/g,"")+"”":"",s.pages?"pp. "+s.pages:"",s.url,extra.archive?"archived at "+extra.archive:""]
    .map(clean).filter(Boolean).join(", ");
}

const field=$("link"),button=$("get-link"),box=$("link-message");
const tell=(t,tone="error")=>say(box,t,tone);
function fill(result,how,extra={}){
  const words=countWords(result.text);
  if(words<40){tell("Only "+words+" words came through. The page may load its text with scripts or need a sign-in. Save the page from your browser and use Open saved page, or paste the text.");return}
  // Article first, then source details, so the details are paired with this article.
  article.value=result.text;article.dispatchEvent(new Event("input",{bubbles:true}));
  $("metadata").value=sourceLine(result.source,extra);$("metadata").dispatchEvent(new Event("input",{bubbles:true}));
  wordCount();
  const missing=["author","date","title"].filter(k=>!result.source[k]);
  tell((extra.deadOriginal?"The original page is gone; used the Wayback Machine copy. ":extra.archive?"Imported an archived copy. ":"")+
    "Imported "+words.toLocaleString()+" words from "+how+"."+(missing.length?" Add the "+missing.join(", ")+" and the author’s credentials to the source details.":" Add the author’s credentials to the source details."),"note");
  if($("auto-cut").checked&&!pending)cutByMethod();
}
async function getLink(){
  let url=field.value.trim();
  if(!url){tell("Paste a link to an article first.");field.focus();return}
  if(!/^https?:\/\//i.test(url))url="https://"+url;
  button.disabled=true;button.querySelector("span").textContent="Getting…";say(box);
  try{
    const res=await fetch("api/fetch?url="+encodeURIComponent(url),{cache:"no-store"});
    if(!(res.headers.get("content-type")||"").includes("json"))throw Object.assign(new Error(),{service:true});
    const data=await res.json();
    if(!data.ok){
      tell(data.message+(data.code==="blocked"?" Open it in your browser, save the page (Ctrl+S or ⌘S), then choose Open saved page.":data.code==="dead"?" Paste the text if you have a copy.":""));
      return;
    }
    const r=extract(data.html,data.url);
    if(data.archiveUrl)r.source.url=data.url;
    fill(r,host(data.url)||"the link",{archive:data.archiveUrl,deadOriginal:data.deadOriginal});
  }catch(e){
    tell(e.service||e instanceof TypeError?"Link import needs this site’s server, which isn’t running here. Use Open saved page or paste the text, or start the site with node server.js.":"Couldn’t import that link. Paste the text instead.");
  }finally{button.disabled=false;button.querySelector("span").textContent="Get article"}
}
button.onclick=getLink;
field.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();getLink()}});
$("open-page").onclick=()=>$("page-file").click();
$("page-file").addEventListener("change",e=>{
  const file=e.target.files[0];e.target.value="";if(!file)return;
  if(file.size>15*1024*1024){tell("That file is too large.");return}
  const reader=new FileReader();
  reader.onload=()=>{
    const html=String(reader.result||"");
    if(!/<(?:html|body|p)[\s>]/i.test(html)){fill({text:html,source:{}},file.name);return}
    // Browsers note the page address when saving: <!-- saved from url=(0071)https://… -->
    const saved=html.match(/<!--\s*saved from url=\(\d+\)(\S+?)\s*-->/i)?.[1]||"";
    fill(extract(html,/^https?:/i.test(saved)?saved:""),file.name);
  };
  reader.onerror=()=>tell("That file couldn’t be read.");
  reader.readAsText(file);
});
})();
