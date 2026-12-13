"use strict";
// Link and saved-page import. Fills the article and source details from a web page, then cuts with the
// selected method. Paywalled or bot-protected pages are reported, never bypassed: save the page from
// your browser instead. Dead links use the Wayback Machine (see server/fetch-handler.js).
(()=>{
const {extract,sourceLine,host}=SourceExtract;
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
