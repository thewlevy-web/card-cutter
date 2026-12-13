// Run the whole site, including link import, on your computer: node server.js -> http://localhost:8080
// (python3 -m http.server still works for everything except link import.)
const http=require("node:http"),fs=require("node:fs"),path=require("node:path");
const {handleFetch}=require("./server/fetch-handler.js");
const PORT=+process.env.PORT||8080,ROOT=path.join(__dirname,"dist");
const opts={allowPrivate:process.env.CUTTER_ALLOW_PRIVATE==="1",waybackApi:process.env.CUTTER_WAYBACK_API};
const TYPES={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json"};
http.createServer(async(req,res)=>{
  const u=new URL(req.url,"http://localhost");
  if(u.pathname==="/api/fetch"){
    const out=await handleFetch(u.searchParams.get("url"),opts);
    res.writeHead(out.status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"});
    return res.end(JSON.stringify(out.body));
  }
  const file=path.join(ROOT,path.normalize(u.pathname==="/"?"/index.html":decodeURIComponent(u.pathname)));
  if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);return res.end("Not found")}
  res.writeHead(200,{"Content-Type":TYPES[path.extname(file)]||"application/octet-stream"});
  fs.createReadStream(file).pipe(res);
}).listen(PORT,()=>console.log("Debate Card Cutter on http://localhost:"+PORT));
