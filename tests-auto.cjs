// Run with node tests-auto.cjs (after npm install in automation/). Runs the scheduled pipeline end to end
// against a local mock web: news search, OpenAlex, a feed, articles, a paywall, a dead link and Google Drive.
const assert=require("node:assert/strict");
const http=require("node:http"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {execFileSync}=require("node:child_process");

const art=(title,author,date,paras)=>`<!doctype html><html><head><title>${title}</title><meta name="author" content="${author}">
<meta property="article:published_time" content="${date}"><meta property="og:site_name" content="Mock Review"></head><body><nav>Home · Subscribe</nav>
<article><h1>${title}</h1>${paras.map(p=>"<p>"+p+"</p>").join("")}</article><footer>© Mock Review. Sign up for our newsletter.</footer></body></html>`;
const NORM=art("Ban treaty strengthens norms","Riley Example","2026-12-10",[
  "Joining the nuclear ban treaty would strengthen the norm against nuclear use, according to a survey of diplomats from forty countries conducted this year by an independent research group.",
  "Respondents said a signature by a nuclear-armed state would make other governments less likely to consider nuclear weapons, because it would signal that the norm against nuclear use is gaining strength among the most powerful states.",
  "However, the survey does not show that joining the treaty would reduce the number of warheads in existing arsenals, and the authors caution that their sample was limited."]);
const VERIFY=art("Verification gaps in the ban treaty","Sam Placeholder","2026-12-11",[
  "The nuclear ban treaty cannot verify disarmament because it lacks an inspection body with the authority to confirm that warheads have been dismantled, according to arms control specialists interviewed for this report.",
  "Without verification provisions, states that join the ban treaty face no independent check on their claims, which critics argue undermines confidence in the treaty and in disarmament pledges more broadly.",
  "Supporters respond that verification arrangements could be negotiated later, but no such arrangement has been agreed."]);
const OFFTOPIC=art("Local team wins title","Pat Sports","2026-12-12",[
  "The local basketball team won the regional championship on Saturday night after a dramatic overtime victory that thrilled fans packed into the arena from across the county.",
  "The coach praised the players for their resilience throughout a long season that included injuries, travel delays and several narrow losses before the playoffs began in earnest.",
  "Fans celebrated in the streets until late in the evening, and the city plans a parade next weekend to honor the team and its coaching staff."]);
const ABSTRACT="We examine whether the nuclear ban treaty can verify disarmament. Using interviews with inspectors and treaty negotiators, we find that the treaty cannot verify disarmament under its current text, because it delegates verification to a future competent international authority that does not yet exist. We conclude that verification gaps remain the most significant obstacle to nuclear-armed states joining the treaty.";
const inverted={};ABSTRACT.split(" ").forEach((w,i)=>(inverted[w]=inverted[w]||[]).push(i));

let base,uploads=[],tokenCalls=0;
const server=http.createServer((req,res)=>{
  if(req.method==="POST")return; // handled below
  const u=new URL(req.url,"http://x"),send=(code,body,type="text/html; charset=utf-8")=>{res.writeHead(code,{"Content-Type":type});res.end(body)};
  const rss=items=>`<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items.map(i=>`<item><title>${i.t}</title><link>${i.l}</link><description>${i.d||""}</description><pubDate>${new Date().toUTCString()}</pubDate></item>`).join("")}</channel></rss>`;
  if(u.pathname==="/bing"){
    const q=u.searchParams.get("q");
    const items=/norm/.test(q)?[{t:"Ban treaty strengthens norms",l:base+"/click?url="+encodeURIComponent(base+"/norm.html?utm_source=x")},{t:"Paywalled analysis",l:base+"/paywall"},{t:"Local team wins",l:base+"/offtopic.html"}]
      :[{t:"Verification gaps",l:base+"/click?url="+encodeURIComponent(base+"/verify.html")},{t:"Old link",l:base+"/gone"}];
    return send(200,rss(items),"application/rss+xml");
  }
  if(u.pathname==="/openalex"){
    const results=/verif/i.test(u.searchParams.get("search"))?[{title:"Verification and the Ban Treaty",publication_date:"2026-06-01",doi:"https://doi.org/10.0000/mock",
      authorships:[{author:{display_name:"Avery Quinn"}},{author:{display_name:"Jo Okafor"}},{author:{display_name:"Lee Ruiz"}}],
      best_oa_location:{landing_page_url:base+"/paper.pdf",source:{display_name:"Journal of Mock Studies"}},abstract_inverted_index:inverted}]:[];
    return send(200,JSON.stringify({results}),"application/json");
  }
  if(u.pathname==="/feed.xml")return send(200,rss([{t:"New report on ban treaty verification gaps",l:base+"/verify-feed.html",d:"Inspection and verification of disarmament"},{t:"Cooking with lentils",l:base+"/lentils.html",d:"recipes"}]),"application/rss+xml");
  if(u.pathname==="/norm.html")return send(200,NORM);
  if(u.pathname==="/verify.html"||u.pathname==="/verify-feed.html"||u.pathname==="/mine.html")return send(200,VERIFY);
  if(u.pathname==="/offtopic.html")return send(200,OFFTOPIC);
  if(u.pathname==="/paywall")return send(403,"Subscribe");
  if(u.pathname==="/gone")return send(404,"no");
  if(u.pathname==="/paper.pdf")return send(200,"%PDF-1.4","application/pdf");
  if(u.pathname==="/wayback")return send(200,JSON.stringify({archived_snapshots:{}}),"application/json");
  if(u.pathname==="/click")return send(302,"",undefined);
  res.writeHead(404);res.end();
});
server.on("request",(req,res)=>{
  if(req.method!=="POST")return;
  let body=[];req.on("data",c=>body.push(c));req.on("end",()=>{
    body=Buffer.concat(body);
    if(req.url.startsWith("/token")){tokenCalls++;res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({access_token:"tok-123"}));return}
    if(req.url.startsWith("/upload")){
      uploads.push({auth:req.headers.authorization,type:req.headers["content-type"],body:body.toString("latin1")});
      res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({id:"f"+uploads.length,name:"x"}));return;
    }
  });
});

// The app's own backup validator, loaded the same way tests-prep.cjs does.
function appValidate(){
  const read=p=>fs.readFileSync("dist/"+p,"utf8"),page=read("index.html"),source=page.split("<script>")[1].split("</script>")[0],app=read("prep.js");
  const core=source.slice(0,source.indexOf("// End of the model"))+source.slice(source.indexOf("function passageRanges"),source.indexOf("function formattedCard"));
  const el={addEventListener(){},querySelector(){return null},querySelectorAll(){return []},focus(){},selectedOptions:[{}],showModal(){},scrollIntoView(){},close(){},innerHTML:"",dataset:{}};
  const body=core+"\nlet currentCard=null;\n"+read("document.js")+"\n"+app.replace('(()=>{','return (()=>{').slice(0,app.indexOf("function closePrep")+7)+"return {validate,mergePrep};})();";
  return new Function("$","window","document","localStorage","notify","say","account","saved","crypto",body)(()=>el,{},{addEventListener(){},querySelectorAll:()=>[]},{getItem:()=>null,setItem(){}},()=>{},()=>{},{value:"gemini"},()=>"",crypto);
}

(async()=>{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));base="http://127.0.0.1:"+server.address().port;
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"cutter-auto-"));
  const cfg={topic:"Test topic",arguments:[
    {claim:"Joining the nuclear ban treaty would strengthen the norm against nuclear use",queries:["ban treaty norm"]},
    {claim:"The nuclear ban treaty cannot verify disarmament",queries:["ban treaty verification"]}],
    feeds:[{name:"Mock think tank",url:base+"/feed.xml"}],links:[{url:base+"/mine.html",argument:"The nuclear ban treaty cannot verify disarmament"}],
    method:"quick",length:"medium",days:7,perQuery:5,maxCards:10,pauseMs:0};
  fs.writeFileSync(path.join(tmp,"config.json"),JSON.stringify(cfg));
  const env={...process.env,CUTTER_NEWS_RSS:base+"/bing",CUTTER_OPENALEX:base+"/openalex",CUTTER_ALLOW_PRIVATE:"1",CUTTER_WAYBACK_API:base+"/wayback",
    CUTTER_OUT:path.join(tmp,"out"),CUTTER_STATE:path.join(tmp,"seen.json"),GDRIVE_FOLDER_ID:"folder-9",GDRIVE_CLIENT_ID:"c",GDRIVE_CLIENT_SECRET:"s",GDRIVE_REFRESH_TOKEN:"r",
    GDRIVE_TOKEN_URL:base+"/token",GDRIVE_UPLOAD_URL:base+"/upload",GITHUB_STEP_SUMMARY:path.join(tmp,"summary.md")};
  const run=()=>new Promise((ok,bad)=>require("node:child_process").execFile("node",["automation/run.cjs",path.join(tmp,"config.json")],{env},(e,out,err)=>e?bad(new Error(err||e.message)):ok(out)));
  const log=await run();
  const files=fs.readdirSync(env.CUTTER_OUT);
  const report=fs.readFileSync(path.join(env.CUTTER_OUT,files.find(f=>f.startsWith("Report"))),"utf8");
  const lib=JSON.parse(fs.readFileSync(path.join(env.CUTTER_OUT,files.find(f=>f.startsWith("Library"))),"utf8"));
  const docx=fs.readFileSync(path.join(env.CUTTER_OUT,files.find(f=>f.endsWith(".docx"))));
  if(process.env.SHOW)console.log(log+"\n"+report);
  let n=0;const ok=(name,cond,detail)=>{n++;assert.ok(cond,name+(detail?"\n"+detail:""));console.log("ok  "+name)};

  ok("writes a Word backfile, a Library import file and a report",files.length===3&&docx.toString("hex",0,4)==="504b0304",files.join(", "));
  const tags=lib.library.map(c=>c.tag);
  ok("cuts the relevant news article, found through the news-search redirect",tags.some(t=>/strengthen the norm/.test(t))&&lib.library.some(c=>c.credit==="Example 26"),JSON.stringify(lib.library.map(c=>[c.tag,c.credit])));
  ok("uses the exact OpenAlex abstract when the paper is a PDF, with journal metadata",lib.library.some(c=>/Quinn/.test(c.credit)&&/Journal of Mock Studies/.test(c.citation)&&/verify disarmament/.test(c.blocks.flat().map(r=>r.text).join(""))),JSON.stringify(lib.library.map(c=>c.citation)));
  ok("the same article at three addresses (search, feed, your link) is cut once and reported",/Same article as one already cut/.test(report)&&lib.library.filter(c=>/inspection body/.test(c.blocks.flat().map(r=>r.text).join(""))).length===1);
  ok("feed items are matched to an argument; unrelated items are ignored",!/lentils/.test(report)&&/verify-feed\.html|mine\.html|verify\.html/.test(report));
  ok("paywall reported, not bypassed",/paywall — This site blocks automatic access/.test(report),report);
  ok("off-topic article skipped for relevance",/offtopic\.html — Doesn’t support the argument/.test(report),report);
  ok("dead link with no archive reported",/gone — .*No archived copy/.test(report),report);
  ok("tracking parameters don't create duplicates",(report.match(/norm\.html/g)||[]).length<=1);
  ok("every card is marked for review in the import file",lib.library.every(c=>c.tag.startsWith("[auto] ")));
  const V=appValidate();
  ok("import file passes the app's own backup validator",(()=>{const d=V.validate(lib);return d.library.length===lib.library.length&&d.library.every(c=>c.blocks.flat().some(r=>r.style==="highlight"))})());
  ok("import merges into existing prep without losing anything",V.mergePrep({version:1,active:"",cases:[],library:[],folders:[],blocks:[]},lib).library.length===lib.library.length);
  if(process.env.SHOW)console.log(JSON.stringify(lib.library.filter(c=>/strengthen the norm/.test(c.tag)).map(c=>c.blocks.flat().filter(r=>r.style==="highlight").map(r=>r.text))));
  ok("highlighted text is verbatim from the source",lib.library.filter(c=>/strengthen the norm/.test(c.tag)).every(c=>c.blocks.flat().filter(r=>r.style==="highlight").every(r=>NORM.replace(/<[^>]+>/g," ").replace(/\s+/g," ").includes(r.text.trim().replace(/\s+/g," ")))));
  ok("uploads the Word file and import file to the Drive folder with the OAuth token",tokenCalls===1&&uploads.length===2&&uploads.every(u=>u.auth==="Bearer tok-123"&&u.body.includes('"parents":["folder-9"]')),JSON.stringify(uploads.map(u=>u.auth)));
  ok("GitHub step summary gets the report",fs.readFileSync(env.GITHUB_STEP_SUMMARY,"utf8").includes("cards cut"));

  // Second run: everything already seen, nothing new to cut or upload.
  fs.rmSync(env.CUTTER_OUT,{recursive:true});uploads=[];
  const log2=await run();
  ok("second run skips sources it has already seen",/0 new\./.test(log2)&&/0 cards/.test(log2)&&uploads.length===0,log2);

  // API method: the AI's selections go through the app's exact-text alignment.
  const cfg2={...cfg,method:"gemini",minRelevance:0};fs.writeFileSync(path.join(tmp,"config2.json"),JSON.stringify(cfg2));
  const env2={...env,GEMINI_API_KEY:"k",NODE_OPTIONS:'--require "'+path.join(__dirname,"tests-auto-mock-ai.cjs")+'"',CUTTER_STATE:path.join(tmp,"seen2.json"),CUTTER_OUT:path.join(tmp,"out2"),GDRIVE_FOLDER_ID:""};
  const log3=await new Promise((r,b)=>require("node:child_process").execFile("node",["automation/run.cjs",path.join(tmp,"config2.json")],{env:env2},(e,o,er)=>e?b(new Error(er||e.message)):r(o)));
  const out2=fs.readdirSync(env2.CUTTER_OUT),lib2=JSON.parse(fs.readFileSync(path.join(env2.CUTTER_OUT,out2.find(f=>f.startsWith("Library"))),"utf8"));
  const rep2=fs.readFileSync(path.join(env2.CUTTER_OUT,out2.find(f=>f.startsWith("Report"))),"utf8");
  ok("API method cuts with the AI's tag and citation",lib2.library.some(c=>c.tag==="[auto] AI tag: Joining the nuclear ban treaty would strengthen the norm against nuclear use"&&c.credit==="Mock 26"),log3+"\n"+rep2);
  ok("an AI reply that changes a word is rejected, not used",/offtopic\.html — AI cut rejected/.test(rep2),rep2);
  ok("missing API key stops the run with a clear message",await new Promise(r=>require("node:child_process").execFile("node",["automation/run.cjs",path.join(tmp,"config2.json")],{env:{...env2,GEMINI_API_KEY:"",CUTTER_STATE:path.join(tmp,"seen3.json")}},(e,o,er)=>r(!!e&&/GEMINI_API_KEY secret is not set/.test(er)))));

  // Service-account sign-in builds a signed token request.
  const {privateKey}=crypto.generateKeyPairSync("rsa",{modulusLength:2048,privateKeyEncoding:{type:"pkcs8",format:"pem"},publicKeyEncoding:{type:"spki",format:"pem"}});
  process.env.GDRIVE_TOKEN_URL=base+"/token";
  const drive=require("./automation/lib/drive.cjs");
  const tok=await drive.token({GDRIVE_FOLDER_ID:"f",GDRIVE_SERVICE_ACCOUNT:JSON.stringify({client_email:"svc@x.iam",private_key:privateKey})});
  ok("service-account sign-in works (Shared Drive option)",tok==="tok-123");
  console.log("Passed "+n+" automation checks.");
  server.close();
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
