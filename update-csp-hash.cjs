// After editing an inline <script> in dist/index.html or dist/oauth.html, run: node update-csp-hash.cjs
// It recomputes each page's script SHA-256 and updates its Content-Security-Policy so the browser will run it.
const fs=require("node:fs"),crypto=require("node:crypto");
for(const file of ["dist/index.html","dist/oauth.html"]){
  if(!fs.existsSync(file))continue;
  const page=fs.readFileSync(file,"utf8");
  const source=page.split("<script>")[1].split("</script>")[0];
  const hash="sha256-"+crypto.createHash("sha256").update(source).digest("base64");
  const next=page.replace(/'sha256-[A-Za-z0-9+/=]+'/,"'"+hash+"'");
  if(next===page&&!page.includes(hash))throw new Error("CSP hash not found in "+file);
  fs.writeFileSync(file,next);console.log(file+": "+hash);
}
