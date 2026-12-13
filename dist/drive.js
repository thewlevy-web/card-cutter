"use strict";
// Google Drive for each user of the app. Sign-in happens in a Google popup; the app asks only for
// the drive.file permission, so it can see and change only files and folders it created itself.
// The access token is kept in this tab's session storage and expires after about an hour.
const PrepDrive=(()=>{
  const cfg=(typeof window!=="undefined"&&window.CUTTER_DRIVE)||{};
  const API="https://www.googleapis.com",SCOPE="https://www.googleapis.com/auth/drive.file";
  const FOLDER="Debate Card Cutter",TOKEN="debate-prep.drive.token",PREFS="debate-prep.drive.v1";
  const store={
    get(area,k){try{return JSON.parse(area.getItem(k)||"null")}catch{return null}},
    set(area,k,v){try{if(v==null)area.removeItem(k);else area.setItem(k,JSON.stringify(v))}catch{}}
  };
  const prefs=()=>({auto:false,words:false,folderId:"",backupId:"",...store.get(localStorage,PREFS)});
  const setPrefs=patch=>store.set(localStorage,PREFS,{...prefs(),...patch});
  const configured=()=>/^[\w.-]+\.apps\.googleusercontent\.com$/.test(cfg.clientId||"");
  const token=()=>{const t=store.get(sessionStorage,TOKEN);return t&&t.expires>Date.now()+30000?t.value:""};
  const connected=()=>!!token();
  // Remembers that this browser connected before, so the app can offer a one-click reconnect.
  const known=()=>!!prefs().folderId;

  // The popup returns to oauth.html, which reports back over a BroadcastChannel (works even when
  // Google's page cuts the popup's link to this window).
  function connect(){
    if(!configured())return Promise.reject(new Error("Google Drive isn’t set up on this copy of the app yet. Whoever hosts it needs to add a Google client ID (see the README)."));
    const state=crypto.randomUUID(),redirect=new URL("oauth.html",location.href).href.split("#")[0];
    const url="https://accounts.google.com/o/oauth2/v2/auth?"+new URLSearchParams({client_id:cfg.clientId,redirect_uri:redirect,response_type:"token",
      scope:SCOPE,include_granted_scopes:"true",state,prompt:known()?"":"consent"});
    const popup=window.open(url,"cutter-google","popup,width=520,height=640");
    if(!popup)return Promise.reject(new Error("Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again."));
    return new Promise((resolve,reject)=>{
      const channel=new BroadcastChannel("cutter-oauth");
      const done=(fn,arg)=>{channel.close();window.removeEventListener("message",onMessage);clearTimeout(timer);fn(arg)};
      const handle=m=>{
        if(!m||m.type!=="cutter-oauth"||m.state!==state)return;
        if(m.error||!m.access_token)return done(reject,new Error(m.error==="access_denied"?"Google sign-in was cancelled.":"Google sign-in failed ("+(m.error||"no token")+")."));
        store.set(sessionStorage,TOKEN,{value:m.access_token,expires:Date.now()+(Number(m.expires_in)||3600)*1000});
        done(resolve,true);
      };
      const onMessage=e=>{if(e.origin===location.origin)handle(e.data)};
      channel.onmessage=e=>handle(e.data);window.addEventListener("message",onMessage);
      const timer=setTimeout(()=>done(reject,new Error("Google sign-in timed out. Try again.")),180000);
    });
  }
  async function call(path,opts={}){
    const t=token();if(!t)throw Object.assign(new Error("Reconnect Google Drive to continue."),{reconnect:true});
    const res=await fetch(API+path,{...opts,headers:{...(opts.headers||{}),Authorization:"Bearer "+t},cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer"});
    if(res.status===401){store.set(sessionStorage,TOKEN,null);throw Object.assign(new Error("Your Google sign-in expired. Reconnect Google Drive."),{reconnect:true})}
    const data=opts.raw?res:await res.json().catch(()=>({}));
    if(!res.ok)throw new Error("Google Drive: "+(data?.error?.message||"error "+res.status));
    return data;
  }
  const q=s=>"'"+String(s).replace(/\\/g,"\\\\").replace(/'/g,"\\'")+"'";
  async function whoami(){const d=await call("/drive/v3/about?fields=user(displayName,emailAddress)");return d.user||{}}
  async function folder(){
    const saved=prefs().folderId;
    if(saved){try{const f=await call("/drive/v3/files/"+encodeURIComponent(saved)+"?fields=id,trashed,webViewLink");if(!f.trashed)return f}catch(e){if(e.reconnect)throw e}}
    const found=await call("/drive/v3/files?"+new URLSearchParams({q:"mimeType='application/vnd.google-apps.folder' and name="+q(FOLDER)+" and trashed=false",fields:"files(id,webViewLink)",spaces:"drive"}));
    const f=found.files?.[0]||await call("/drive/v3/files?fields=id,webViewLink",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:FOLDER,mimeType:"application/vnd.google-apps.folder"})});
    setPrefs({folderId:f.id});return f;
  }
  // Creates a file in the app folder, or replaces the contents of fileId when given.
  async function upload(name,data,type,{fileId="",convert=false}={}){
    const blob=data instanceof Blob?data:new Blob([data],{type});
    if(fileId){
      try{return await call("/upload/drive/v3/files/"+encodeURIComponent(fileId)+"?uploadType=media&fields=id,name,webViewLink",{method:"PATCH",headers:{"Content-Type":type},body:blob})}
      catch(e){if(e.reconnect)throw e}// the file was deleted: create a new one
    }
    const dir=await folder(),meta={name,parents:[dir.id]};
    if(convert){meta.mimeType="application/vnd.google-apps.document";meta.name=name.replace(/\.docx$/i,"")}
    const b="cutter"+crypto.randomUUID().replace(/-/g,"");
    const body=new Blob(["--"+b+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+JSON.stringify(meta)+"\r\n--"+b+"\r\nContent-Type: "+type+"\r\n\r\n",blob,"\r\n--"+b+"--"]);
    return call("/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",{method:"POST",headers:{"Content-Type":"multipart/related; boundary="+b},body});
  }
  // Backups and import files the app can see: its own folder, plus files named like the automation's.
  async function listImports(){
    const dir=await folder();
    const query="trashed=false and (mimeType='application/json' or name contains '.json') and ("+q(dir.id)+" in parents or name contains 'Library import' or name contains 'Debate prep backup')";
    const d=await call("/drive/v3/files?"+new URLSearchParams({q:query,fields:"files(id,name,modifiedTime,size)",orderBy:"modifiedTime desc",pageSize:"50",spaces:"drive"}));
    return d.files||[];
  }
  async function readJSON(id){const res=await call("/drive/v3/files/"+encodeURIComponent(id)+"?alt=media",{raw:true});return JSON.parse(await res.text())}
  async function backup(json){
    const p=prefs(),f=await upload("Debate prep backup.json",json,"application/json",{fileId:p.backupId});
    setPrefs({backupId:f.id});return f;
  }
  async function disconnect(){
    const t=token();store.set(sessionStorage,TOKEN,null);setPrefs({auto:false,words:false,folderId:"",backupId:""});
    if(t)try{await fetch("https://oauth2.googleapis.com/revoke?token="+encodeURIComponent(t),{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},credentials:"omit"})}catch{}
  }
  return {configured,connected,known,connect,whoami,folder,upload,listImports,readJSON,backup,disconnect,prefs,setPrefs};
})();
// prep.js looks this up through globalThis, so its tests can run without Drive.
globalThis.PrepDrive=PrepDrive;
