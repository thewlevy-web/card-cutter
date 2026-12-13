"use strict";
// Article and source-detail extraction from a web page's HTML. Shared by the browser (import.js)
// and the scheduled automation (automation/run.cjs). Needs DOMParser and, optionally, Mozilla Readability.
(root=>{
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
  const doc=new root.DOMParser().parseFromString(String(html||""),"text/html");
  let art=null;
  try{const R=root.Readability;if(typeof R==="function")art=new R(doc.cloneNode(true),{charThreshold:200}).parse()}catch{art=null}
  const source=readSource(doc,pageUrl,art);
  let paras=art?.content?paragraphs(new root.DOMParser().parseFromString(art.content,"text/html").body):[];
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

const api={extract,sourceLine,fmtDate,host};
if(typeof module==="object"&&module.exports)module.exports=api;else root.SourceExtract=api;
})(typeof window!=="undefined"?window:globalThis);
