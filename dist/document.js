"use strict";
// One paragraph model drives the preview, clipboard, spoken text and editable DOCX.
const PrepDoc=(()=>{
  const esc=v=>String(v??"").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"})[c]);
  const styles={
    title:[16,"142C26",1],heading:[13,"006B52",1],caption:[9,"41635A",1],
    tag:[11,"161F1C",1],cite:[10,"374945"],credit:[11,"006149",1],
    speech:[11,"10271F",1],context:[8,"5A6963"],underline:[11,"171E1B",0,1],
    highlight:[11,"111111",1,1,1],item:[11,"006B52",0,1],note:[10,"435B53"]
  };
  const spoken=new Set(["speech","credit","highlight"]);
  function paragraph(text,style="speech",extra={}){
    return {runs:[{style,text:String(text||"").trim()}],...extra};
  }
  const compact=pars=>pars.filter(p=>p&&p.runs.some(r=>r.text.trim()));
  const plain=pars=>compact(pars).map(p=>p.runs.map(r=>r.text).join("").trim()).join("\n");
  function read(pars){
    const lines=[];
    for(const p of compact(pars)){
      let runs=[];
      for(const r of p.runs){
        if(spoken.has(r.style)||!r.text.trim())runs.push(r);
        else if(runs.length){lines.push({runs});runs=[]}
      }
      if(runs.length)lines.push({runs});
    }
    return compact(lines);
  }
  function timing(pars,wpm){
    const words=countWords(plain(read(pars))),sec=Math.round(60*words/wpm);
    return {words,sec,time:Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0")};
  }
  function html(pars){
    return compact(pars).map(p=>{
      const body=p.runs.map(r=>{
        const [size,color,b,u,h]=styles[r.style]||styles.context;
        const css="font-size:"+size+"pt;color:#"+color+";"+(b?"font-weight:bold;":"")+(u?"text-decoration:underline;":"")+(h?"background-color:#fef08a;mso-highlight:yellow;":"");
        return '<span style="'+css+'">'+esc(r.text).replace(/\n/g,"<br>")+'</span>';
      }).join("");
      const style=p.runs[0].style, top=style==="heading"?12:style==="caption"||style==="tag"?6:0;
      return '<p style="font-family:Calibri,Arial,sans-serif;line-height:1.22;margin:'+top+'pt 0 3pt;font-size:11pt;overflow-wrap:anywhere">'+body+'</p>';
    }).join("");
  }
  function clipboard(pars){
    return {plain:plain(pars),rich:'<!doctype html><html><head><meta charset="utf-8"></head><body><!--StartFragment-->'+html(pars)+'<!--EndFragment--></body></html>'};
  }
  const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const word="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const ns="http://schemas.openxmlformats.org/package/2006/relationships";
  const rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  // Named styles follow Verbatim's conventions so cards paste cleanly into Verbatim files.
  const runStyle={underline:"StyleUnderline",highlight:"Emphasis",credit:"Cite"};
  function runXML(r){
    const [size,color,b,u,h]=styles[r.style]||styles.context;
    const props=(runStyle[r.style]?'<w:rStyle w:val="'+runStyle[r.style]+'"/>':'')+'<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>'+(b?'<w:b/>':'')+'<w:color w:val="'+color+'"/><w:sz w:val="'+size*2+'"/>'+(h?'<w:highlight w:val="yellow"/>':'')+(u?'<w:u w:val="single"/>':'');
    return '<w:r><w:rPr>'+props+'</w:rPr>'+r.text.split(/\r?\n/).map(t=>'<w:t xml:space="preserve">'+esc(t)+'</w:t>').join('<w:br/>')+'</w:r>';
  }
  function docx(pars){
    const body=compact(pars).map((p,i)=>{
      const style=p.runs[0].style,head=style==="heading",linked=p.target!=null;
      const props=(head?'<w:pStyle w:val="Heading1"/>':style==="tag"?'<w:pStyle w:val="Heading4"/>':'')+(['title','heading','caption','tag','cite','credit'].includes(style)?'<w:keepNext/>':'')+
        '<w:spacing w:before="'+(head?210:style==="tag"||style==="caption"?110:0)+'" w:after="60" w:line="268" w:lineRule="auto"/>';
      let runs=p.runs.map(runXML).join("");
      if(linked)runs='<w:hyperlink w:anchor="block_'+Number(p.target)+'">'+runs+'</w:hyperlink>';
      if(p.anchor!=null)runs='<w:bookmarkStart w:id="'+i+'" w:name="block_'+Number(p.anchor)+'"/>'+runs+'<w:bookmarkEnd w:id="'+i+'"/>';
      return "<w:p><w:pPr>"+props+"</w:pPr>"+runs+"</w:p>";
    }).join("");
    const types="application/vnd.openxmlformats-officedocument.wordprocessingml.";
    return zip({
      "[Content_Types].xml":xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="'+types+'document.main+xml"/><Override PartName="/word/styles.xml" ContentType="'+types+'styles+xml"/></Types>',
      "_rels/.rels":xml+'<Relationships xmlns="'+ns+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="word/document.xml"/></Relationships>',
      "word/_rels/document.xml.rels":xml+'<Relationships xmlns="'+ns+'"><Relationship Id="rId1" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>',
      "word/styles.xml":xml+'<w:styles xmlns:w="'+word+'"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>'+
        '<w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="3"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>'+
        '<w:style w:type="character" w:styleId="Cite"><w:name w:val="Style Style Bold + 12 pt"/><w:qFormat/><w:rPr><w:b/></w:rPr></w:style>'+
        '<w:style w:type="character" w:styleId="StyleUnderline"><w:name w:val="Style Underline"/><w:qFormat/><w:rPr><w:u w:val="single"/></w:rPr></w:style>'+
        '<w:style w:type="character" w:styleId="Emphasis"><w:name w:val="Emphasis"/><w:qFormat/><w:rPr><w:b/><w:u w:val="single"/></w:rPr></w:style></w:styles>',
      "word/document.xml":xml+'<w:document xmlns:w="'+word+'"><w:body>'+body+'<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="900" w:right="1050" w:bottom="900" w:left="1050" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>'
    });
  }
  // Uncompressed ZIP using UTF-8 XML. Export never posts the document to a server.
  function zip(files){
    const encoder=new TextEncoder(),parts=[],directory=[];
    const u16=n=>new Uint8Array([n,n>>>8]),u32=n=>new Uint8Array([n,n>>>8,n>>>16,n>>>24]);
    const length=arr=>arr.reduce((n,v)=>n+v.length,0);
    const table=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);return n});
    const paths=Object.keys(files);
    for(const path of paths){
      const name=encoder.encode(path),data=encoder.encode(files[path]);
      let hash=-1;
      for(const b of data)hash=(hash>>>8)^table[(hash^b)&255];
      const info=[u16(20),u16(0x800),u16(0),u16(0),u16(33),u32(~hash),u32(data.length),u32(data.length),u16(name.length),u16(0)];
      directory.push(u32(0x02014b50),u16(20),...info,u16(0),u16(0),u16(0),u32(0),u32(length(parts)),name);
      parts.push(u32(0x04034b50),...info,name,data);
    }
    return new Blob([...parts,...directory,u32(0x06054b50),u16(0),u16(0),u16(paths.length),u16(paths.length),u32(length(directory)),u32(length(parts)),u16(0)],{type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
  }
  function save(blob,filename){
    const a=document.createElement("a");
    a.download=filename.replace(/[\\/:*?"<>|\x00-\x1f]/g,"-").slice(-145);
    a.href=URL.createObjectURL(blob);document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  return {esc,paragraph,plain,html,read,timing,clipboard,docx,save};
})();
