// After editing the inline <script> in dist/index.html, run: node update-csp-hash.cjs
// It recomputes the script's SHA-256 and updates the Content-Security-Policy so the browser will run it.
const fs=require("node:fs"),crypto=require("node:crypto");
const file="dist/index.html",page=fs.readFileSync(file,"utf8");
const source=page.split("<script>")[1].split("</script>")[0];
const hash="sha256-"+crypto.createHash("sha256").update(source).digest("base64");
const next=page.replace(/'sha256-[A-Za-z0-9+/=]+'/,"'"+hash+"'");
if(next===page&&!page.includes(hash))throw new Error("CSP hash not found");
fs.writeFileSync(file,next);console.log("CSP script hash:",hash);
