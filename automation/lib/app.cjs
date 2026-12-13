// Loads the app's own code in Node so scheduled runs cut, check and format cards exactly as the app does.
// The cutter model comes from the inline script in dist/index.html (the same slices the tests use).
"use strict";
const fs=require("node:fs"),path=require("node:path");
const {DOMParser}=require("linkedom");
const DIST=path.join(__dirname,"..","..","dist");
const read=f=>fs.readFileSync(path.join(DIST,f),"utf8");

function loadCutter(){
  const page=read("index.html"),source=page.split("<script>")[1].split("</script>")[0];
  const at=s=>{const i=source.indexOf(s);if(i<0)throw new Error("App code changed: missing "+s);return i};
  const code=source.slice(0,at("// End of the model"))+source.slice(at("function passageRanges"),at("function formattedCard"));
  return new Function(code+"\nreturn {providers,quickCut,alignCard,requestAI,cleanArticle,sentences,checkCard,evidenceBlocks,countWords,keywords,singleLine,highlights,CutterError};")();
}
function loadDoc(countWords){
  return new Function("countWords","document",read("document.js")+"\nreturn PrepDoc;")(countWords,undefined);
}
function loadExtract(){
  globalThis.DOMParser=DOMParser;
  globalThis.Readability=require(path.join(DIST,"readability.js"));
  return require(path.join(DIST,"source-extract.js"));
}
const cutter=loadCutter(),doc=loadDoc(cutter.countWords),extract=loadExtract();

// Same as prep.js: the short oral credit ("Smith 25") before the bracketed citation.
function creditOf(cite){const lead=cite.split("[")[0].trim();return lead.length<65&&!/https?:\/\//i.test(lead)&&(/(?:\d{2}|n\.d\.)\s*$/i.test(lead)||cite.includes("["))?lead:""}
// Same as prep.js fromCutter(): the card shape used by cases, blocks, the library and backups.
function prepCard(card){
  return {tag:cutter.singleLine(card.tag),citation:cutter.singleLine(card.citation),credit:creditOf(card.citation),blocks:cutter.evidenceBlocks(card,"compact")};
}
// Same as prep.js cardDoc().
function cardDoc(c){
  const P=doc.paragraph,ps=[P(c.tag,"tag")],cite=c.citation.trim(),credit=c.credit.trim();
  if(credit&&cite.startsWith(credit))ps.push({runs:[{text:credit,style:"credit"},{text:cite.slice(credit.length),style:"cite"}]});
  else ps.push(P(cite,"cite"),P(credit,"credit"));
  return [...ps,...c.blocks.map(runs=>({runs}))];
}
module.exports={cutter,doc,extract,prepCard,cardDoc,creditOf};
