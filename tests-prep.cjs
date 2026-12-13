// Run with node tests-prep.cjs. The site has no build or server dependencies.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const crypto=require("node:crypto");
const read=path=>fs.readFileSync("dist/"+path,"utf8");
const page=read("index.html"),source=page.split("<script>")[1].split("</script>")[0],app=read("prep.js");
assert.ok(page.includes("sha256-"+crypto.createHash("sha256").update(source).digest("base64")));
const core=source.slice(0,source.indexOf("// End of the model"))+source.slice(source.indexOf("function passageRanges"),source.indexOf("function formattedCard"));
const dbSource=new Map(),elements=new Map();
const localStorage={getItem:key=>dbSource.get(key)??null,setItem:(k,v)=>dbSource.set(k,v)};
function $(id){
  if(!elements.has(id))elements.set(id,{id,addEventListener(){},querySelector(){return null},querySelectorAll(){return []},focus(){},selectedOptions:[{}],showModal(){this.open=true},scrollIntoView(){},close(){this.open=false},innerHTML:"",dataset:{}});
  return elements.get(id);
}
const document={addEventListener(){},querySelectorAll:()=>[]};
const run=()=>{
  // Core test doesn't need a live page. Expose a scoped in-memory cutter to prep.
  const body=core+"\nlet currentCard=null;\n"+read("document.js")+"\n"+app.replace('(()=>{','return (()=>{').slice(0,app.indexOf("function closePrep")+7)+`
    return {validate,mergePrep,db,save,getCase,fromCutter,parseCards,markData,caseDoc,contDoc,fileDoc,blockDoc,autoRole,folderId,results,libraryAdd,cardDoc,bodyText,renderCase,renderBlocks,renderLibrary,show:()=>root.innerHTML,html:id=>$(id).innerHTML,draftJob,reviewAI,applyAI,setJob:j=>aiState=j,selectBlock:b=>blockDraft=b,markSentence,moveCard,
    D,chatJob,quickCut,cleanArticle,sampleCard,newBlock,searchScore,norm,changes:()=>aiState?.changes,
    importChat,fromRows,setCut:c=>currentCard=c,newCont,ROLES,backups,backup:()=>JSON.parse(localStorage.getItem(KEY))};
  })();`;
  return new Function("$","window","document","localStorage","notify","say","account","saved","crypto",body)($,{},document,localStorage,()=>{},()=>{},{value:"gemini"},()=>"",crypto);
};
async function test(){
  const w=run(),{db,D}=w;
  const c=w.getCase();
  c.name='Test <Case> & "example"';c.side="NEG";c.intro="Our opening here.";c.resolution="Resolved …";
  c.conts[0].title="Funding";
  const sourceText="Facilities earn tax revenue.\n\nOne district saw extra funding. Only the first year was measured.\n\nOther evidence is here.";
  const job=w.chatJob({meta:"Sample",article:sourceText,tag:"Funding",length:"medium",date:"01/01/2026"});
  const answer={id:job.id,tag:"Some districts receive funds.",citation:"Smith 25 [Sample, 2025]",underlined:[2,3],highlighted:[2]};
  w.setCut(w.importChat(job,JSON.stringify(answer)));
  const cut=w.fromCutter();
  assert.equal(w.bodyText(cut),"One district saw extra funding. Only the first year was measured.");
  assert.equal(cut.credit,"Smith 25");
  assert.equal(D.plain(D.read(w.cardDoc(cut))),"Smith 25\nOne district saw extra funding.");
  assert.equal(w.libraryAdd(cut),true);assert.equal(w.libraryAdd(cut),false);
  const pasted=w.parseCards("Test tag\nLee 21 [Source]\nOne\t two.\n\n\nThree.\n---\nMore.\nFox 20 [Source]\nOther <files> & 23% remain.");
  assert.equal(pasted.length,2);assert.equal(w.bodyText(pasted[0]),"One two. Three.");
  assert.equal(w.markData(pasted[0])[0].rows.length,2);
  assert.ok(D.html(w.cardDoc(pasted[1])).includes("Other &lt;files&gt; &amp; 23% remain."));
  c.conts[0].parts[0].cards.push(cut);c.conts.push(w.newCont("Context"));
  w.moveCard("0,0,0","1,3");assert.equal(c.conts[1].parts[3].cards[0],cut);
  w.moveCard("1,3,0","0,0");c.conts[0].parts[3].cards.push(pasted[0]);
  c.conts[1].parts[1].cards.push(pasted[1]);
  assert.equal(D.timing(w.caseDoc(c),120).words,3+3+2+5+2+3+3+2+4);
  // Skipped cards stay in the case but are left out of timing and the speech.
  const skippedWords=D.timing(w.cardDoc(pasted[1]),120).words;pasted[1].skip=true;
  assert.ok(skippedWords>0);
  assert.equal(D.timing(w.caseDoc(c),120).words,3+3+2+5+2+3+3+2+4-skippedWords);
  assert.ok(!D.plain(w.caseDoc(c)).includes("Other <files>"));
  assert.deepEqual(w.validate({version:1,active:"",cases:[c],folders:[],blocks:[],library:[]}).cases[0].conts[1].parts[1].cards[0].skip,true);
  delete pasted[1].skip;
  w.renderCase();
  assert.match(w.show(),/Case Builder/);assert.match(w.html("case-paper"),/Test &lt;Case&gt; &amp;/);
  assert.match(w.html("case-check"),/link/);
  const folder=w.folderId("Local taxes"),b=w.newBlock(folder);
  b.title='AT: Funding & revenue';b.response="Compare local revenue.";b.cards.push(cut);b.tags="districts, finance";db.blocks.push(b);
  const b2=w.newBlock();b2.title="AT: Other claim";b2.response="Another response.";b2.star=true;db.blocks.push(b2);
  assert.ok(w.searchScore("district funding","a district","funding")>w.searchScore("district funding","another","contrast"));
  assert.equal(w.results()[0].id,b2.id);
  w.renderBlocks();assert.match(w.show(),/Local taxes/);assert.match(w.html("matches"),/AT: Funding &amp;/);
  w.renderLibrary();assert.match(w.html("library-list"),/Some districts/);
  assert.equal(w.save(),true);const data=w.backup();assert.deepEqual(w.validate(data),data);
  dbSource.set("debate-card-cutter.v1.key.gemini","do-not-export");
  assert.ok(!JSON.stringify(w.backup()).includes("do-not-export"));
  assert.equal(w.validate({...data,key:"do-not-export"}).key,undefined);
  const r=run();assert.deepEqual(r.db,data);
  assert.deepEqual(w.mergePrep(db,data),db);
  const fresh=w.mergePrep({version:1,active:"",cases:[],library:[],folders:[],blocks:[]},data);
  assert.equal(fresh.blocks[0].folder,fresh.folders[0].id);assert.equal(fresh.cases[0].name,c.name);
  assert.throws(()=>w.validate({...data,library:[{tag:"bad",blocks:[[{}]]}]}));
  const ai=w.draftJob("cont",0);w.setJob(ai);
  assert.ok(!ai.prompt.includes("do-not-export")&&!ai.prompt.includes("Other <files>"));
  assert.throws(()=>w.reviewAI(JSON.stringify({id:ai.id,changes:[{key:"evidence",value:"replacement"}]})));
  w.reviewAI(JSON.stringify({id:ai.id,changes:[{key:"C1.1",value:"Limited to the first year."}],guidance:"Needs a link."}));
  assert.equal(c.conts[0].parts[1].note,"");w.changes()[0].f.set(w.changes()[0].v);
  assert.equal(c.conts[0].parts[1].note,"Limited to the first year.");
  assert.deepEqual(cut,db.library[0]);
  const docs=[w.caseDoc(c),w.fileDoc(db.blocks,"Districts")];
  for(const [i,pars] of docs.entries()){
    const bytes=Buffer.from(await D.docx(pars).arrayBuffer());assert.equal(bytes.toString("hex",0,4),"504b0304");
    if(process.argv[2])fs.writeFileSync(process.argv[2]+"/test-"+i+".docx",bytes);
  }
  console.log("Passed cutter transfer, multi-paste, timing, order, search, layout, backup roundtrip, draft validation and DOCX checks.");
}
test().catch(e=>{console.error(e);process.exitCode=1});

