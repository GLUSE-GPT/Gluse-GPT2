// GLUSE GPT V2 — Render-ready streaming server. Requires Node.js 18+.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 10000);
const HOST = '0.0.0.0';
const ROOT = __dirname;
const MAX_BODY = 768 * 1024;
const UPSTREAM_TIMEOUT_MS = 90000;
const MIME = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.ico':'image/x-icon'};

function send(res,status,data,type='application/json; charset=utf-8'){
  res.writeHead(status,{'Content-Type':type,'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','Cache-Control':'no-store'});
  res.end(typeof data==='string'?data:JSON.stringify(data));
}
function readJson(req){
  return new Promise((resolve,reject)=>{
    let raw='';
    req.setEncoding('utf8');
    req.on('data',chunk=>{raw+=chunk;if(raw.length>MAX_BODY){reject(new Error('Request quá lớn (tối đa 1 MB).'));req.destroy();}});
    req.on('end',()=>{try{resolve(JSON.parse(raw||'{}'));}catch(_){reject(new Error('JSON không hợp lệ.'));}});
    req.on('error',reject);
  });
}
async function chat(req,res){
  const apiKey=process.env.OPENROUTER_API_KEY;
  if(!apiKey)return send(res,503,{error:'Thiếu OPENROUTER_API_KEY trong Render → Environment.'});
  let body;
  try{body=await readJson(req);}catch(err){return send(res,400,{error:err.message||'Request không hợp lệ.'});}
  if(!Array.isArray(body.messages)||!body.messages.length||body.messages.length>60)return send(res,400,{error:'Danh sách tin nhắn không hợp lệ.'});
  const mode=['fast','smart','deep'].includes(body.mode)?body.mode:'smart';
  const FREE_MODELS={fast:['baidu/ernie-5.5-flash-preview:free','nvidia/nemotron-3-ultra-550b-a55b:free','google/gemma-4-26b-a4b-it:free','openrouter/free'],smart:['nvidia/nemotron-3-ultra-550b-a55b:free','baidu/ernie-5.5-flash-preview:free','google/gemma-4-31b-it:free','openrouter/free'],deep:['nvidia/nemotron-3-ultra-550b-a55b:free','baidu/ernie-5.5-flash-preview:free','google/gemma-4-31b-it:free','openrouter/free']};
  // Only accept explicitly free model overrides; ignore legacy paid-model settings.
  const override=process.env['GLUSE_MODEL_'+mode.toUpperCase()];
  const models=override&&(override==='openrouter/free'||override.endsWith(':free'))?[override,...FREE_MODELS[mode].filter(x=>x!==override)]:FREE_MODELS[mode];
  const modeConfig={fast:{temperature:0.35,max_tokens:1600},smart:{temperature:0.55,max_tokens:3600},deep:{temperature:0.65,max_tokens:6000}}[mode];
  const messages=body.messages.map(m=>({role:m&&['user','assistant','system'].includes(m.role)?m.role:'user',content:String(m&&m.content!=null?m.content:'').slice(0,30000)}));
  if(mode==='deep')messages.unshift({role:'system',content:'Bạn đang ở chế độ Chuyên sâu. Hãy phân tích kỹ, chia bước rõ ràng, kiểm tra giả định và đưa ra câu trả lời chính xác, có cấu trúc. Không bịa thông tin.'});
  if(mode==='fast')messages.unshift({role:'system',content:'Bạn đang ở chế độ Nhanh. Trả lời trực tiếp, súc tích, ưu tiên kết quả và các bước thiết thực.'});
  if(mode==='smart')messages.unshift({role:'system',content:'Bạn đang ở chế độ Thông minh. Cân bằng độ chính xác, chiều sâu và sự súc tích; hỏi lại chỉ khi thật sự thiếu dữ kiện.'});
  const aborter=new AbortController();
  const timeout=setTimeout(()=>aborter.abort(new Error('Upstream timeout')),UPSTREAM_TIMEOUT_MS);
  res.on('close',()=>{if(!res.writableEnded)aborter.abort();});
  try{
    const upstream=await fetch('https://openrouter.ai/api/v1/chat/completions',{
      method:'POST',
      headers:{'Authorization':'Bearer '+apiKey,'Content-Type':'application/json','HTTP-Referer':process.env.SITE_URL||`https://${req.headers.host||'localhost'}`,'X-Title':'GLUSE GPT'},
      body:JSON.stringify({models,messages,temperature:modeConfig.temperature,max_tokens:modeConfig.max_tokens,stream:true}),
      signal:aborter.signal
    });
    if(!upstream.ok){
      const raw=await upstream.text();let data={};try{data=JSON.parse(raw)}catch(_){}
      const message=data&&data.error&&data.error.message?String(data.error.message).slice(0,450):`OpenRouter HTTP ${upstream.status}`;
      return send(res,upstream.status,{error:message});
    }
    if(!upstream.body)return send(res,502,{error:'Nhà cung cấp không hỗ trợ streaming.'});
    res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no','X-Content-Type-Options':'nosniff'});
    const reader=upstream.body.getReader();
    try{
      while(true){
        const part=await reader.read();
        if(part.done)break;
        if(!res.write(Buffer.from(part.value)))await new Promise(resolve=>res.once('drain',resolve));
      }
      if(!res.writableEnded)res.end();
    }finally{reader.releaseLock();}
  }catch(err){
    if(aborter.signal.aborted&&!res.headersSent){return send(res,504,{error:'AI phản hồi quá lâu hoặc kết nối bị ngắt. Bạn thử lại nhé.'});}
    if(aborter.signal.aborted)return;
    if(!res.headersSent)return send(res,502,{error:err&&err.name==='TimeoutError'?'AI phản hồi quá lâu. Thử lại.':'Không kết nối được OpenRouter. Kiểm tra mạng hoặc API key.'});
    if(!res.writableEnded)res.end();
  }finally{clearTimeout(timeout);}
}
const server=http.createServer(async(req,res)=>{
  let url;
  try{url=new URL(req.url,`http://${req.headers.host||'localhost'}`);}catch(_){return send(res,400,{error:'URL không hợp lệ.'});}
  if(req.method==='GET'&&url.pathname==='/health')return send(res,200,{ok:true,app:'GLUSE GPT',version:'3.4',ai:'Nemotron + ERNIE + free-only fallback'});
  if(req.method==='POST'&&url.pathname==='/api/chat')return chat(req,res);
  if(url.pathname.startsWith('/api/'))return send(res,404,{error:'API route không tồn tại.'});
  if(req.method!=='GET'&&req.method!=='HEAD')return send(res,405,{error:'Method not allowed.'});
  let pathname;try{pathname=decodeURIComponent(url.pathname);}catch(_){return send(res,400,'Bad path','text/plain; charset=utf-8');}
  if(pathname==='/')pathname='/index.html';
  const file=path.resolve(ROOT,'.'+pathname);
  if(!file.startsWith(ROOT+path.sep)&&file!==path.join(ROOT,'index.html'))return send(res,403,'Forbidden','text/plain; charset=utf-8');
  fs.stat(file,(err,stat)=>{
    if(err||!stat.isFile())return send(res,404,'Not found','text/plain; charset=utf-8');
    res.writeHead(200,{'Content-Type':MIME[path.extname(file).toLowerCase()]||'application/octet-stream','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','X-Frame-Options':'DENY','Permissions-Policy':'camera=(), microphone=(), geolocation=()','Cache-Control':path.extname(file)==='.html'?'no-cache':'public, max-age=300'});
    if(req.method==='HEAD')return res.end();
    fs.createReadStream(file).pipe(res);
  });
});
server.listen(PORT,HOST,()=>console.log(`GLUSE GPT V3.4 listening on ${HOST}:${PORT}`));
