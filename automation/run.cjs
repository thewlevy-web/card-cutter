#!/usr/bin/env node
// Scheduled card cutting: find sources for each argument in config.json, import them with the app's own
// link-import code, cut and check cards with the app's own cutter, then write a Word backfile, a Library
// import file and a report (and upload them to Google Drive if configured).
// Usage: node run.cjs [config.json]   Outputs go to automation/out/<date>/ (or $CUTTER_OUT).
"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {cutter,doc,extract,prepCard,cardDoc}=require("./lib/app.cjs");
const {discover,overlap,urlKey}=require("./lib/discover.cjs");
const {handleFetch}=require("../server/fetch-handler.js");
const drive=require("./lib/drive.cjs");

const KEYS={gemini:"GEMINI_API_KEY",openai:"OPENAI_API_KEY",anthropic:"ANTHROPIC_API_KEY"};
const today=new Date(),stamp=today.toISOString().slice(0,10);
const doa=today.toLocaleDateString("en-US",{year:"numeric",month:"2-digit",day:"2-digit"});
const fetchOpts={allowPrivate:process.env.CUTTER_ALLOW_PRIVATE==="1",waybackApi:process.env.CUTTER_WAYBACK_API};
const STATE=process.env.CUTTER_STATE||path.join(__dirname,"state","seen.json");

function loadJSON(file,fallback){try{return JSON.parse(fs.readFileSync(file,"utf8"))}catch(e){if(fallback!==undefined)return fallback;throw e}}
function validateConfig(cfg){
  const errs=[];
  if(!Array.isArray(cfg.arguments)||!cfg.arguments.length)errs.push("Add at least one argument with a claim.");
  (cfg.arguments||[]).forEach((a,i)=>{if(!a||typeof a.claim!=="string"||!a.claim.trim())errs.push("Argument "+(i+1)+" needs a claim.")});
  if(cfg.method&&cfg.method!=="quick"&&!KEYS[cfg.method])errs.push('method must be "quick", "gemini", "openai" or "anthropic".');
  if(cfg.length&&!["short","medium","long"].includes(cfg.length))errs.push('length must be "short", "medium" or "long".');
  if(errs.length)throw new Error("config: "+errs.join(" "));
}
// Scholarly metadata from OpenAlex is more reliable than page scraping for journals.
function mergeScholarly(source,s){
  if(!s)return source;
  const out={...source};
  if(s.authors.length)out.author=s.authors.length<=2?s.authors.join(" and "):s.authors.slice(0,-1).join(", ")+" and "+s.authors.at(-1);
  if(s.date)out.date=extract.fmtDate(s.date);
  if(s.journal)out.publication=s.journal;
  if(s.title)out.title=s.title;
  if(s.doi&&!out.url)out.url=s.doi;
  return out;
}
async function cutOne(cand,cfg){
  const method=cfg.method||"quick";
  // 1. Get the page with the app's own fetch rules (paywalls reported, dead links -> Wayback).
  const got=await handleFetch(cand.url,fetchOpts);
  let text="",source={},archive="";
  if(got.body.ok){
    const r=extract.extract(got.body.html,got.body.url);
    text=r.text;source=r.source;archive=got.body.archiveUrl||"";
    if(archive)source.url=got.body.url;
  }
  // Open-access papers: fall back to the exact abstract when the page itself can't be read.
  const minWords=cfg.minWords??50;
  if(cutter.countWords(text)<minWords&&cand.scholarly?.abstract&&cutter.countWords(cand.scholarly.abstract)>=minWords){
    text=cand.scholarly.abstract;source={url:cand.url};
  }
  if(!got.body.ok&&!text)return {skip:got.body.message||"Couldn’t fetch the page."};
  if(cutter.countWords(text)<minWords)return {skip:"Too little readable text ("+cutter.countWords(text)+" words); the page may need a browser or a sign-in."};
  source=mergeScholarly(source,cand.scholarly);
  if(!source.url)source.url=cand.url;
  const meta=extract.sourceLine(source,{archive});
  const draft={meta,tag:cand.argument,article:cutter.cleanArticle(text),rawArticle:text,date:doa,length:cfg.length||"medium"};
  // 2. Cut with the app's cutter. Every selection is verified against the article text.
  let card;
  if(method==="quick")card=cutter.quickCut(draft);
  else{
    const key=process.env[KEYS[method]];
    if(!key)throw new Error("method is "+method+" but the "+KEYS[method]+" secret is not set.");
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),90000);
    try{card=cutter.alignCard(draft.article,await cutter.requestAI(method,key,draft,ctl.signal))}
    catch(e){if(e instanceof cutter.CutterError)return {skip:"AI cut rejected: "+e.message};throw e}
    finally{clearTimeout(timer)}
  }
  // 3. Relevance: the read text must actually be about the argument.
  const read=cutter.highlights(card).join(" "),fit=overlap(cand.argument,read);
  if(fit<(cfg.minRelevance??0.34))return {skip:"Doesn’t support the argument closely enough ("+Math.round(fit*100)+"% of its key words in the highlighted text)."};
  const checks=cutter.checkCard(card,{});
  // The same story often appears at several addresses (syndication, feeds, your own list).
  const textKey="text:"+crypto.createHash("sha256").update(cutter.singleLine(draft.article).toLowerCase().slice(0,600)).digest("hex").slice(0,20);
  return {card:prepCard(card),checks,fit,archive,meta,textKey};
}
function report(cfg,results,skipped,errors){
  const lines=["# Auto-cut cards — "+stamp,"",(cfg.topic?"**Topic:** "+cfg.topic+"\n\n":"")+
    "**"+results.length+" cards cut**, "+skipped.length+" sources skipped. Method: "+(cfg.method||"quick")+". Every card is verbatim from its source; review tags and highlighting before reading.",""];
  for(const arg of cfg.arguments){
    const mine=results.filter(r=>r.argument===arg.claim);
    lines.push("## "+arg.claim,"");
    if(!mine.length)lines.push("_No cards this run._","");
    for(const r of mine){
      lines.push("- **"+r.card.credit+"** — "+r.url+" ("+r.via+")");
      for(const c of r.checks)lines.push("  - "+({error:"Fix",warn:"Check",note:"Note"})[c.level]+": "+c.msg);
    }
    lines.push("");
  }
  if(skipped.length){lines.push("## Skipped","");for(const s of skipped)lines.push("- "+s.url+" — "+s.reason);lines.push("")}
  if(errors.length){lines.push("## Problems finding sources","");for(const e of errors)lines.push("- "+e);lines.push("")}
  return lines.join("\n");
}
async function main(){
  const cfgPath=path.resolve(process.argv[2]||path.join(__dirname,"config.json"));
  const cfg=loadJSON(cfgPath);validateConfig(cfg);
  const outDir=path.resolve(process.env.CUTTER_OUT||path.join(__dirname,"out",stamp));
  fs.mkdirSync(outDir,{recursive:true});
  const seen=loadJSON(STATE,{});
  // Forget addresses after 120 days so long-running topics can revisit updated pages.
  for(const [k,v] of Object.entries(seen))if(Date.now()-Date.parse(v)>120*864e5)delete seen[k];

  console.log("Finding sources for "+cfg.arguments.length+" argument(s)…");
  const {candidates,errors}=await discover(cfg);
  const fresh=candidates.filter(c=>!seen[urlKey(c.url)]);
  console.log(candidates.length+" found, "+fresh.length+" new.");
  const results=[],skipped=[],max=Number(process.env.MAX_CARDS)||cfg.maxCards||12;
  for(const cand of fresh){
    if(results.length>=max)break;
    seen[urlKey(cand.url)]=today.toISOString();
    try{
      const r=await cutOne(cand,cfg);
      if(!r.skip&&seen[r.textKey])r.skip="Same article as one already cut.";
      if(r.skip){skipped.push({url:cand.url,reason:r.skip});console.log("  skip  "+cand.url+" — "+r.skip);continue}
      seen[r.textKey]=today.toISOString();
      results.push({...r,url:cand.url,via:cand.via,argument:cand.argument});
      console.log("  cut   "+cand.url+" ("+r.card.credit+")");
    }catch(e){
      if(/secret is not set/.test(e.message))throw e;
      skipped.push({url:cand.url,reason:"Error: "+e.message});console.log("  error "+cand.url+" — "+e.message);
    }
    await new Promise(r=>setTimeout(r,cfg.pauseMs??1500)); // be polite to sites
  }
  // Word backfile: cards grouped by argument, each followed by its review notes.
  const P=doc.paragraph,pars=[P("Auto-cut cards — "+stamp,"title"),P(cfg.topic||"","note")];
  for(const arg of cfg.arguments){
    const mine=results.filter(r=>r.argument===arg.claim);if(!mine.length)continue;
    pars.push(P(arg.claim,"heading"));
    for(const r of mine){
      pars.push(...cardDoc(r.card));
      const notes=r.checks.filter(c=>c.level!=="note"||/qualifier/.test(c.msg)).map(c=>({error:"Fix",warn:"Check",note:"Note"})[c.level]+": "+c.msg);
      pars.push(P("Auto-cut from "+r.url+" ("+r.via+"). Review before reading."+(notes.length?" "+notes.join(" "):""),"note"));
    }
  }
  const files=[];
  const docName="Auto cards "+stamp+".docx";
  files.push({name:docName,type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",data:Buffer.from(await doc.docx(pars).arrayBuffer())});
  // Library import: Card Cutter → Backups → Import adds these as new library cards.
  const backup={version:1,cases:[],active:"",folders:[],blocks:[],library:results.map(r=>({...r.card,tag:"[auto] "+r.card.tag}))};
  files.push({name:"Library import "+stamp+".json",type:"application/json",data:Buffer.from(JSON.stringify(backup))});
  const md=report(cfg,results,skipped,errors);
  files.push({name:"Report "+stamp+".md",type:"text/markdown",data:Buffer.from(md)});
  for(const f of files)fs.writeFileSync(path.join(outDir,f.name),f.data);
  fs.mkdirSync(path.dirname(STATE),{recursive:true});fs.writeFileSync(STATE,JSON.stringify(seen,null,1));
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,md+"\n");
  console.log("\n"+results.length+" cards, "+skipped.length+" skipped. Files in "+outDir);
  const mode=drive.configured();
  if(mode&&results.length){
    const up=await drive.upload(files.filter(f=>!/\.md$/.test(f.name)));
    console.log("Uploaded to Google Drive ("+mode+"): "+up.map(u=>u.name).join(", "));
  }else if(mode)console.log("No new cards, so nothing was uploaded to Google Drive.");
}
if(require.main===module)main().catch(e=>{console.error("Run failed: "+e.message);process.exitCode=1});
module.exports={main,cutOne,validateConfig,mergeScholarly};
