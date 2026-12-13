// Test-only preload: answers Gemini requests with exact substrings of the article (and one tampered reply).
const real=globalThis.fetch;
globalThis.fetch=async(url,opts)=>{
  if(!String(url).includes("generativelanguage.googleapis.com"))return real(url,opts);
  const prompt=JSON.parse(JSON.parse(opts.body).contents[0].parts[0].text);
  const art=prompt.articleText,first=art.split("\n\n")[0],sent=first.match(/^.*?[.!?](?=\s|$)/)[0];
  const tamper=/basketball/.test(art);
  const answer={tag:"AI tag: "+prompt.requestedClaim,citation:"Mock 26 [Mock, 2026]",underlined:[first],highlighted:[tamper?sent.replace("won","lost"):sent]};
  return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(answer)}]},finishReason:"STOP"}]}),{status:200,headers:{"Content-Type":"application/json"}});
};
