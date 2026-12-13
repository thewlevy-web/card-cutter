// Run with node tests-cutter.cjs. Tests the cutter model: cleanup, word-level marks and integrity checks.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const page=fs.readFileSync("dist/index.html","utf8");
const source=page.split("<script>")[1].split("</script>")[0];
const model=source.slice(0,source.indexOf("// End of the model"));
const M=new Function(model+"\nreturn {draftCitation,cleanArticle,sentences,quickCut,alignCard,fromLevels,charLevels,checkCard,similarSource,isPageLabel,CutterError};")();

const pdf=`Downloaded from https://www.jstor.org on 12/1/2026
12 INTERNATIONAL SECURITY 45:3
The U.S. has not ratified the treaty. According to Dr. Smith et al., ratifi-
cation would not meaningfully reduce the risk of nuclear use, because
deterrence relationships among the P5 remain intact. However, a 2023 study
by Jones found that 62% of non-nuclear states view the treaty as
"strengthening norms."
Figure 2: Survey responses by region.
13

This does not mean the treaty is irrelevant.`;
let failures=0;
const test=(name,fn)=>{try{fn();console.log("ok  "+name)}catch(e){failures++;console.log("FAIL "+name+"\n     "+e.message)}};

test("PDF clutter is isolated (kept, never merged into quotes) and split words are rejoined",()=>{
  const a=M.cleanArticle(pdf);
  assert.match(a,/ratification would not/);
  for(const label of ["Downloaded from https://www.jstor.org on 12/1/2026","12 INTERNATIONAL SECURITY 45:3","Figure 2: Survey responses by region.","13"])
    assert.ok(a.split("\n\n").includes(label),"isolated: "+label);
  assert.ok(M.isPageLabel("12 INTERNATIONAL SECURITY 45:3")&&!M.isPageLabel("The U.S. has 13 bases."));
});
test("compound words split at a line end keep their hyphen when the next line is capitalised",()=>{
  assert.match(M.cleanArticle("A Franco-\nGerman plan."),/Franco-\nGerman|Franco- German|Franco-German/);
});
test("quick cut never highlights page clutter",()=>{
  const article=M.cleanArticle(pdf);
  const card=M.quickCut({article,meta:"Smith, 2024",tag:"ratification would not reduce nuclear risk",length:"medium",date:"12/13/2026"});
  const read=card.pieces.filter(p=>p.style==="highlight").map(p=>article.slice(p.start,p.end)).join(" ");
  assert.ok(read.length>20);assert.doesNotMatch(read,/jstor|INTERNATIONAL|Figure|^13$/i);
});
test("word-level marks round-trip into verified pieces, with continuous whitespace",()=>{
  const article="Alpha beta gamma. Delta epsilon zeta.\n\nEta theta.";
  const lv=new Uint8Array(article.length);
  const at=w=>article.indexOf(w);
  lv.fill(2,at("beta"),at("gamma")+5);lv.fill(1,at("Delta"),at("zeta")+4);
  const card=M.fromLevels(article,lv,"Tag","Cite 25");
  assert.equal(card.pieces.map(p=>article.slice(p.start,p.end)).join(""),article);
  const hl=card.pieces.filter(p=>p.style==="highlight").map(p=>article.slice(p.start,p.end));
  assert.deepEqual(hl,["beta gamma"]);
  assert.deepEqual([...M.charLevels(card)].slice(at("beta"),at("gamma")+5),Array(10).fill(2));
  assert.deepEqual(card.levels,[2,1,0]);
  assert.throws(()=>M.fromLevels(article,new Uint8Array(article.length),"T","C"),/Highlight at least/);
  assert.throws(()=>M.fromLevels(article,new Uint8Array(3),"T","C"),/source changed/);
});
const cardWith=(article,highlightWords,tag)=>{
  const lv=new Uint8Array(article.length);
  for(const w of highlightWords){const i=article.indexOf(w);lv.fill(2,i,i+w.length)}
  return M.fromLevels(article,lv,tag,"Cite 25");
};
test("checks flag a highlight that skips a negation",()=>{
  const article="Ratification would not reduce the risk of war. Second sentence here.";
  const card=cardWith(article,["Ratification would","reduce the risk of war."],"Ratification reduces risk");
  assert.ok(M.checkCard(card).some(i=>i.level==="error"&&/skips “not”/.test(i.msg)));
});
test("checks flag overclaiming tags and numbers the card lacks, and stay quiet on a clean card",()=>{
  const article="Withdrawal could raise the risk of conflict by 30 percent, analysts say. However, other factors matter more.";
  const s0=article.slice(0,article.indexOf(" However"));
  const bad=M.checkCard(cardWith(article,[s0],"Withdrawal will cause conflict, raising risk 50 percent"));
  assert.ok(bad.some(i=>/says “will”/.test(i.msg)));
  assert.ok(bad.some(i=>/number 50/.test(i.msg)));
  assert.ok(bad.some(i=>/Unread qualifier/.test(i.msg)));
  const good=M.checkCard(cardWith(article,[s0],"Withdrawal could raise conflict risk 30 percent"));
  assert.ok(!good.some(i=>i.level!=="note"),JSON.stringify(good));
});
test("nouns like 'security guarantees' don't hide an overclaim",()=>{
  const article="States that rely on security guarantees are less likely to build weapons. Next one.";
  assert.ok(M.checkCard(cardWith(article,["States that rely on security guarantees are less likely to build weapons."],"Guarantees will stop proliferation")).some(i=>/says “will”/.test(i.msg)));
});
test("stale source details are reported",()=>{
  const card=cardWith("Some text here about things.",["Some text"],"Tag");
  assert.ok(M.checkCard(card,{metaStale:true}).some(i=>i.level==="error"&&/different article/.test(i.msg)));
  assert.equal(M.similarSource("Walmart food security households children grocery","Walmart grocery prices and food security for households"),true);
  assert.equal(M.similarSource("Walmart food security households children grocery","Nuclear treaty ratification deterrence verification"),false);
});
test("API alignment stays strict: any altered quote rejects the cut",()=>{
  const article="Alpha beta gamma. Delta epsilon.";
  assert.throws(()=>M.alignCard(article,{tag:"t",citation:"c",underlined:["Alpha beta gamma."],highlighted:["Alpha beta GAMMA"]}),M.CutterError);
});
test("oral credits: one author, two authors, organisations",()=>{
  const c=meta=>M.draftCitation({meta,date:"12/13/2026"}).split(" [")[0];
  assert.equal(c("Michelle Aiello, University of Kentucky, May 20, 2019"),"Aiello 19");
  assert.equal(c("Dana Sample and Lee Placeholder, March 3, 2025, Example Times"),"Sample & Placeholder 25");
  assert.equal(c("Council on Foreign Relations, 2024"),"Council on Foreign Relations 24");
  assert.equal(c("Smith and Jones Group, 2023"),"Smith and Jones Group 23");
});
if(failures){console.error(failures+" failed");process.exitCode=1}else console.log("Passed cleanup, word-level marks, integrity checks and alignment checks.");
