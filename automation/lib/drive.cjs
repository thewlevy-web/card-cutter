// Optional upload to a Google Drive folder. Two ways to sign in (set as repository secrets):
//  1. Personal Google account: GDRIVE_CLIENT_ID, GDRIVE_CLIENT_SECRET, GDRIVE_REFRESH_TOKEN (one-time OAuth setup).
//  2. Service account, Shared Drives only: GDRIVE_SERVICE_ACCOUNT (the key JSON). Google gives service accounts
//     no storage of their own, so their uploads must go into a Shared Drive folder.
// Plus GDRIVE_FOLDER_ID: the folder to upload into.
"use strict";
const crypto=require("node:crypto");
const TOKEN_URL=()=>process.env.GDRIVE_TOKEN_URL||"https://oauth2.googleapis.com/token";
const UPLOAD_URL=()=>process.env.GDRIVE_UPLOAD_URL||"https://www.googleapis.com/upload/drive/v3/files";
// Personal accounts use the narrow drive.file permission (only files and folders this tool made),
// so drive-auth.cjs creates the upload folder. Service accounts need full Drive access to write into a
// Shared Drive folder someone else created.
const SCOPE_OAUTH="https://www.googleapis.com/auth/drive.file",SCOPE_SERVICE="https://www.googleapis.com/auth/drive";
const b64url=b=>Buffer.from(b).toString("base64").replace(/=+$/,"").replace(/\+/g,"-").replace(/\//g,"_");

function configured(env=process.env){
  if(!env.GDRIVE_FOLDER_ID)return null;
  if(env.GDRIVE_REFRESH_TOKEN&&env.GDRIVE_CLIENT_ID&&env.GDRIVE_CLIENT_SECRET)return "oauth";
  if(env.GDRIVE_SERVICE_ACCOUNT)return "service";
  return null;
}
async function token(env=process.env){
  const mode=configured(env);let body;
  if(mode==="oauth"){
    body=new URLSearchParams({grant_type:"refresh_token",refresh_token:env.GDRIVE_REFRESH_TOKEN,client_id:env.GDRIVE_CLIENT_ID,client_secret:env.GDRIVE_CLIENT_SECRET});
  }else{
    const key=JSON.parse(env.GDRIVE_SERVICE_ACCOUNT),now=Math.floor(Date.now()/1000);
    const unsigned=b64url(JSON.stringify({alg:"RS256",typ:"JWT"}))+"."+b64url(JSON.stringify({iss:key.client_email,scope:SCOPE_SERVICE,aud:TOKEN_URL(),iat:now,exp:now+3600}));
    const sig=crypto.createSign("RSA-SHA256").update(unsigned).sign(key.private_key);
    body=new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:unsigned+"."+b64url(sig)});
  }
  const res=await fetch(TOKEN_URL(),{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body,signal:AbortSignal.timeout(20000)});
  const data=await res.json().catch(()=>({}));
  if(!res.ok||!data.access_token)throw new Error("Google sign-in failed: "+(data.error_description||data.error||res.status));
  return data.access_token;
}
async function upload(files,env=process.env){
  const access=await token(env),done=[];
  for(const f of files){
    const boundary="cutter"+crypto.randomBytes(8).toString("hex");
    const meta={name:f.name,parents:[env.GDRIVE_FOLDER_ID]};
    if(env.GDRIVE_CONVERT==="1"&&/\.docx$/i.test(f.name)){meta.mimeType="application/vnd.google-apps.document";meta.name=f.name.replace(/\.docx$/i,"")}
    const body=Buffer.concat([
      Buffer.from("--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+JSON.stringify(meta)+"\r\n--"+boundary+"\r\nContent-Type: "+f.type+"\r\n\r\n"),
      Buffer.from(f.data),Buffer.from("\r\n--"+boundary+"--")]);
    const res=await fetch(UPLOAD_URL()+"?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink",{method:"POST",
      headers:{Authorization:"Bearer "+access,"Content-Type":"multipart/related; boundary="+boundary},body,signal:AbortSignal.timeout(60000)});
    const data=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error("Drive upload of "+f.name+" failed: "+(data.error?.message||res.status)+(/storage quota/i.test(data.error?.message||"")?" (service accounts can only upload into a Shared Drive; use the OAuth option for a personal Drive)":""));
    done.push(data);
  }
  return done;
}
module.exports={configured,upload,token,SCOPE_OAUTH};
