// Finds candidate sources for each argument: news search (Bing News RSS, no key), OpenAlex open-access
// papers, RSS/Atom feeds you choose, and links you list. Returns {url, argument, via, title, date, scholarly?}.
"use strict";
const {DOMParser}=require("linkedom");
const UA="DebateCardCutter/1.0 (scheduled source finder)";
const ENDPOINTS={
  news:process.env.CUTTER_NEWS_RSS||"https://www.bing.com/news/search",
  openalex:process.env.CUTTER_OPENALEX||"https://api.openalex.org/works"
};
const STOP=new Set("the and for with that this from will would could have has are was were not but its their into about over under more less than they them what when which who how why can may might should does did been being also such any all our your".split(" "));
const words=t=>new Set(String(t||"").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)?.filter(w=>!STOP.has(w)).map(w=>w.replace(/(?:ies)$/,"y").replace(/([^s])s$/,"$1"))||[]);
function overlap(a,b){const x=words(a),y=words(b);if(!x.size)return 0;let n=0;for(const w of x)if(y.has(w))n++;return n/x.size}

async function get(url,accept){
  const res=await fetch(url,{headers:{"User-Agent":UA,Accept:accept||"*/*"},signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw new Error("HTTP "+res.status+" from "+new URL(url).hostname);
  return res;
}
const xml=t=>new DOMParser().parseFromString(t,"text/xml");
const text=(el,sel)=>el.querySelector(sel)?.textContent?.trim()||"";
function freshEnough(date,days){const t=Date.parse(date);return !days||Number.isNaN(t)||Date.now()-t<=days*864e5}

// Bing News RSS links point at a click-tracker; the real address is in its url= parameter.
function newsLink(link){
  try{const u=new URL(link);const real=u.searchParams.get("url");return real&&/^https?:/i.test(real)?real:link}catch{return link}
}
async function news(arg,cfg){
  const out=[];
  for(const q of arg.queries||[arg.claim]){
    const u=new URL(ENDPOINTS.news);u.searchParams.set("q",q);u.searchParams.set("format","rss");
    const doc=xml(await (await get(u.href,"application/rss+xml,text/xml")).text());
    for(const item of [...doc.querySelectorAll("item")].slice(0,cfg.perQuery||5)){
      const date=text(item,"pubDate");
      if(!freshEnough(date,cfg.days))continue;
      out.push({url:newsLink(text(item,"link")),title:text(item,"title"),date,argument:arg.claim,via:"news: "+q});
    }
  }
  return out;
}
// OpenAlex abstracts arrive as an inverted index; rebuilding it gives the exact abstract text.
function abstractText(inv){
  if(!inv||typeof inv!=="object")return "";
  const pos=[];for(const [w,list] of Object.entries(inv))for(const i of list)pos[i]=w;
  return pos.filter(Boolean).join(" ");
}
async function openalex(arg,cfg){
  const out=[];
  for(const q of arg.queries||[arg.claim]){
    const u=new URL(ENDPOINTS.openalex);
    const since=new Date(Date.now()-(cfg.scholarDays||365)*864e5).toISOString().slice(0,10);
    u.searchParams.set("search",q);u.searchParams.set("filter","is_oa:true,from_publication_date:"+since);
    u.searchParams.set("per-page",String(cfg.perQuery||3));
    if(cfg.contactEmail)u.searchParams.set("mailto",cfg.contactEmail);
    const data=await (await get(u.href,"application/json")).json();
    for(const w of data.results||[]){
      const loc=w.best_oa_location||w.primary_location||{};
      const url=loc.landing_page_url||w.doi||"";
      if(!url)continue;
      out.push({url,title:w.title||w.display_name||"",date:w.publication_date||"",argument:arg.claim,via:"openalex: "+q,scholarly:{
        authors:(w.authorships||[]).map(a=>a.author?.display_name).filter(Boolean),
        institutions:[...new Set((w.authorships||[]).flatMap(a=>(a.institutions||[]).map(i=>i.display_name)))].slice(0,2),
        journal:loc.source?.display_name||"",doi:w.doi||"",date:w.publication_date||"",title:w.title||"",
        abstract:abstractText(w.abstract_inverted_index)}});
    }
  }
  return out;
}
async function feeds(cfg,args){
  const out=[];
  for(const feed of cfg.feeds||[]){
    const doc=xml(await (await get(feed.url||feed,"application/rss+xml,application/atom+xml,text/xml")).text());
    const items=[...doc.querySelectorAll("item,entry")].slice(0,cfg.perFeed||15);
    for(const it of items){
      const title=text(it,"title"),summary=text(it,"description")||text(it,"summary")||"";
      const link=text(it,"link")||it.querySelector("link")?.getAttribute("href")||"";
      const date=text(it,"pubDate")||text(it,"published")||text(it,"updated");
      if(!link||!freshEnough(date,cfg.days))continue;
      // File each feed item under the argument it matches best; skip items that match none.
      const best=args.map(a=>({a,s:overlap(a.claim+" "+(a.queries||[]).join(" "),title+" "+summary)})).sort((x,y)=>y.s-x.s)[0];
      if(!best||best.s<(cfg.feedMatch??0.25))continue;
      out.push({url:link,title,date,argument:best.a.claim,via:"feed: "+(feed.name||new URL(feed.url||feed).hostname)});
    }
  }
  return out;
}
function links(cfg,args){
  return (cfg.links||[]).map(l=>typeof l==="string"?{url:l}:l).filter(l=>/^https?:\/\//i.test(l.url||""))
    .map(l=>({url:l.url,title:"",date:"",argument:l.argument||args[0]?.claim||"",via:"your link"}));
}
// Same article, different tracking tags: drop utm_*, fbclid and fragments before comparing.
function urlKey(url){
  try{const u=new URL(url);u.hash="";[...u.searchParams.keys()].forEach(k=>{if(/^(utm_|fbclid|gclid|mc_|ocid)/i.test(k))u.searchParams.delete(k)});
    return (u.host.replace(/^www\./,"")+u.pathname.replace(/\/$/,"")+(u.search||"")).toLowerCase()}catch{return String(url).toLowerCase()}
}
async function discover(cfg){
  const args=cfg.arguments||[],found=[],errors=[];
  const sources=cfg.sources||{};
  const tryAdd=async(label,fn)=>{try{found.push(...await fn())}catch(e){errors.push(label+": "+e.message)}};
  found.push(...links(cfg,args));
  for(const arg of args){
    if(sources.news!==false)await tryAdd("News search for “"+arg.claim+"”",()=>news(arg,cfg));
    if(sources.academic!==false)await tryAdd("OpenAlex for “"+arg.claim+"”",()=>openalex(arg,cfg));
  }
  if(sources.feeds!==false)await tryAdd("Feeds",()=>feeds(cfg,args));
  // One entry per address, keeping the first (your links first, then search order).
  const seen=new Set(),unique=[];
  for(const f of found){const key=urlKey(f.url);if(!seen.has(key)){seen.add(key);unique.push(f)}}
  return {candidates:unique,errors};
}
module.exports={discover,abstractText,newsLink,overlap,urlKey,ENDPOINTS};
