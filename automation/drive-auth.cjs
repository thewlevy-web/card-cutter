#!/usr/bin/env node
// One-time Google Drive setup for a personal Google account. Run on your own computer:
//   node automation/drive-auth.cjs YOUR_CLIENT_ID YOUR_CLIENT_SECRET
// It opens Google sign-in, creates a "Debate Card Cutter" folder (the one the app uses) in your Drive and prints the four values
// to add as GitHub repository secrets. Needs an OAuth client of type "Desktop app" (see automation/README.md).
"use strict";
const http=require("node:http"),crypto=require("node:crypto");
const {SCOPE_OAUTH}=require("./lib/drive.cjs");
const [clientId,clientSecret,folderName="Debate Card Cutter"]=process.argv.slice(2);
if(!clientId||!clientSecret){console.error("Usage: node automation/drive-auth.cjs CLIENT_ID CLIENT_SECRET [folder name]");process.exit(1)}
const state=crypto.randomBytes(16).toString("hex");
const server=http.createServer(async(req,res)=>{
  const u=new URL(req.url,"http://127.0.0.1");
  if(u.pathname!=="/callback"){res.writeHead(404);return res.end()}
  if(u.searchParams.get("state")!==state){res.writeHead(400);return res.end("State mismatch. Start again.")}
  const code=u.searchParams.get("code");
  if(!code){res.end("Sign-in was cancelled.");server.close();return}
  try{
    const redirect="http://127.0.0.1:"+server.address().port+"/callback";
    const tok=await (await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({code,client_id:clientId,client_secret:clientSecret,redirect_uri:redirect,grant_type:"authorization_code"})})).json();
    if(!tok.refresh_token)throw new Error(tok.error_description||tok.error||"No refresh token returned. Remove the app's access at myaccount.google.com/permissions and try again.");
    const folder=await (await fetch("https://www.googleapis.com/drive/v3/files?fields=id,name",{method:"POST",
      headers:{Authorization:"Bearer "+tok.access_token,"Content-Type":"application/json"},
      body:JSON.stringify({name:folderName,mimeType:"application/vnd.google-apps.folder"})})).json();
    if(!folder.id)throw new Error(folder.error?.message||"Couldn't create the Drive folder.");
    res.end("Done. You can close this tab and return to the terminal.");
    console.log("\nAdd these as GitHub repository secrets (Settings → Secrets and variables → Actions):\n");
    console.log("GDRIVE_CLIENT_ID      = "+clientId);
    console.log("GDRIVE_CLIENT_SECRET  = "+clientSecret);
    console.log("GDRIVE_REFRESH_TOKEN  = "+tok.refresh_token);
    console.log("GDRIVE_FOLDER_ID      = "+folder.id+"   (the new “"+folder.name+"” folder in your Drive)\n");
    console.log("Keep the refresh token private: it lets this tool add files to your Drive.");
  }catch(e){res.end("Setup failed: "+e.message);console.error("Setup failed: "+e.message)}
  server.close();
});
server.listen(0,"127.0.0.1",()=>{
  const p=new URLSearchParams({client_id:clientId,redirect_uri:"http://127.0.0.1:"+server.address().port+"/callback",response_type:"code",
    scope:SCOPE_OAUTH,access_type:"offline",prompt:"consent",state});
  console.log("Open this address in your browser and sign in with the Google account whose Drive should get the cards:\n\nhttps://accounts.google.com/o/oauth2/v2/auth?"+p+"\n");
});
