// GLUSE GPT V3.5 — Gemini-native streaming server. Requires Node.js 18+.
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
    req.on('data',chunk=>{raw+=chunk;if(raw.length>MAX_BODY){reject(new Error('Request quá lớn (tối đa 768 KB).'));req.destroy();}});
    req.on('end',()=>{try{resolve(JSON.parse(raw||'{}'));}catch(_){reject(new Error('JSON không hợp lệ.'));}});
    req.on('error',reject);
  });
}
function geminiContents(input){
  const system=[]; const contents=[];
  for(const m of input){
    const role=m&&m.role;
    const content=String(m&&m.content!=null?m.content:'').slice(0,30000);
    if(!content)continue;
    if(role==='system'){system.push(content);continue;}
    const mapped=role==='assistant'?'model':'user';
    const last=contents[contents.length-1];
    if(last&&last.role===mapped)last.parts[0].text+='\n\n'+content;
    else contents.push({role:mapped,parts:[{text:content}]});
  }
  return {contents,systemInstruction:system.length?{parts:[{text:system.join('\n\n') }]}:undefined};
}
function sseChunk(text){return 'data: '+JSON.stringify({choices:[{index:0,delta:{content:text},finish_reason:null}]})+'\n\n';}
function sseError(message){return 'data: '+JSON.stringify({error:{message}})+'\n\n';}
function errorMessage(data,status){
  const raw=data&&data.error&&data.error.message?String(data.error.message):'';
  if(status===400)return 'Gemini từ chối yêu cầu (400). Kiểm tra nội dung gửi hoặc model trong Render. '+raw.slice(0,240);
  if(status===401)return 'Gemini API key không hợp lệ hoặc bị cắt/kèm dấu cách. Hãy kiểm tra GEMINI_API_KEY trong Render → Environment.';
  if(status===403)return 'Gemini từ chối quyền truy cập (403). Kiểm tra key có được tạo cho Gemini API và project có quyền dùng model.';
  if(status===429)return 'Gemini đang giới hạn lượt gọi (429). Hãy chờ một chút rồi thử lại.';
  return raw.slice(0,350)||`Gemini API trả về HTTP ${status}.`;
}
async function chat(req,res){
  const apiKey=String(process.env.GEMINI_API_KEY||'').trim();
  if(!apiKey)return send(res,503,{error:'Thiếu GEMINI_API_KEY trong Render → Environment. Hãy thêm đúng tên biến rồi Deploy lại.'});
  let body;
  try{body=await readJson(req);}catch(err){return send(res,400,{error:err.message||'Request không hợp lệ.'});}
  if(!Array.isArray(body.messages)||!body.messages.length||body.messages.length>60)return send(res,400,{error:'Danh sách tin nhắn không hợp lệ.'});
  const mode=['fast','smart','deep'].includes(body.mode)?body.mode:'smart';
  const defaults={
    fast:['gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemini-3.8-flash'],
    smart:['gemini-3.8-flash','gemini-3.6-flash','gemini-3.5-flash-lite'],
    deep:['gemini-3.8-flash','gemini-3.6-flash','gemini-3.5-flash-lite']
  };
  const override=String(process.env['GEMINI_MODEL_'+mode.toUpperCase()]||'').trim();
  const models=override?[override,...defaults[mode].filter(x=>x!==override)]:defaults[mode];
  const config={fast:{temperature:0.35,maxOutputTokens:1800},smart:{temperature:0.55,maxOutputTokens:4096},deep:{temperature:0.65,maxOutputTokens:6144}}[mode];
  const systemMode={
    fast:'Bạn đang ở chế độ Nhanh. Trả lời trực tiếp, súc tích, ưu tiên kết quả và các bước thiết thực.',
    smart:'Bạn đang ở chế độ Thông minh. Cân bằng độ chính xác, chiều sâu và sự súc tích; hỏi lại chỉ khi thật sự thiếu dữ kiện.',
    deep:'Bạn đang ở chế độ Chuyên sâu. Phân tích kỹ, chia bước rõ ràng, kiểm tra giả định và trình bày có cấu trúc. Không bịa thông tin.'
  };
  const mapped=geminiContents(body.messages);
  if(!mapped.contents.length)return send(res,400,{error:'Không tìm thấy tin nhắn người dùng hợp lệ.'});
  if(mapped.systemInstruction)mapped.systemInstruction.parts[0].text+='\n\n'+systemMode[mode];
  else mapped.systemInstruction={parts:[{text:systemMode[mode]}]};
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),UPSTREAM_TIMEOUT_MS);
  res.on('close',()=>{if(!res.writableEnded)controller.abort();});
  try{
    let upstream=null, selectedModel='', lastError='';
    for(const model of models){
      const url=`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
      try{
        upstream=await fetch(url,{
          method:'POST',
          headers:{'x-goog-api-key':apiKey,'Content-Type':'application/json'},
          body:JSON.stringify({contents:mapped.contents,systemInstruction:mapped.systemInstruction,generationConfig:{temperature:config.temperature,maxOutputTokens:config.maxOutputTokens}}),
          signal:controller.signal
        });
      }catch(err){lastError='Không kết nối được Gemini API: '+(err.message||'lỗi mạng');break;}
      if(upstream.ok){selectedModel=model;break;}
      let data={};try{data=await upstream.json();}catch(_){}
      lastError=errorMessage(data,upstream.status);
      // Retry another model only for availability/capacity errors, not invalid keys or bad requests.
      if(![404,429,500,502,503,504].includes(upstream.status))return send(res,upstream.status,{error:lastError});
      upstream=null;
    }
    if(!upstream){return send(res,502,{error:lastError||'Các model Gemini hiện không khả dụng. Hãy thử lại sau.'});}
    if(!upstream.body)return send(res,502,{error:'Gemini không trả về luồng dữ liệu.'});
    res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no','X-Content-Type-Options':'nosniff','X-GLUSE-Model':selectedModel});
    const reader=upstream.body.getReader(); const decoder=new TextDecoder(); let buffer='';
    try{
      while(true){
        const part=await reader.read();
        if(part.done)break;
        buffer+=decoder.decode(part.value,{stream:true});
        const lines=buffer.split('\n'); buffer=lines.pop()||'';
        for(const line of lines){
          const trimmed=line.trim(); if(!trimmed.startsWith('data:'))continue;
          const payload=trimmed.slice(5).trim(); if(!payload||payload==='[DONE]')continue;
          let data;try{data=JSON.parse(payload);}catch(_){continue;}
          if(data.error){const msg=String(data.error.message||'Gemini streaming error').slice(0,350);if(!res.writableEnded)res.write(sseError(msg));continue;}
          const parts=data.candidates&&data.candidates[0]&&data.candidates[0].content&&data.candidates[0].content.parts;
          if(Array.isArray(parts))for(const p of parts)if(typeof p.text==='string'&&p.text)if(!res.write(sseChunk(p.text)))await new Promise(resolve=>res.once('drain',resolve));
        }
      }
      if(buffer.trim().startsWith('data:')){
        try{const data=JSON.parse(buffer.trim().slice(5).trim());const parts=data.candidates&&data.candidates[0]&&data.candidates[0].content&&data.candidates[0].content.parts;if(Array.isArray(parts))for(const p of parts)if(typeof p.text==='string'&&p.text)res.write(sseChunk(p.text));}catch(_){}
      }
      if(!res.writableEnded){res.write('data: [DONE]\n\n');res.end();}
    }finally{reader.releaseLock();}
  }catch(err){
    if(controller.signal.aborted){if(!res.headersSent)return send(res,504,{error:'Gemini phản hồi quá lâu hoặc kết nối bị ngắt. Bạn thử lại nhé.'});return;}
    const msg='Lỗi kết nối Gemini: '+String(err&&err.message||'không xác định').slice(0,240);
    if(!res.headersSent)return send(res,502,{error:msg});
    if(!res.writableEnded){res.write(sseError(msg));res.end();}
  }finally{clearTimeout(timeout);}
}
const server=http.createServer(async(req,res)=>{
  let url;try{url=new URL(req.url,`http://${req.headers.host||'localhost'}`);}catch(_){return send(res,400,{error:'URL không hợp lệ.'});}
  if(req.method==='GET'&&url.pathname==='/health')return send(res,200,{ok:true,app:'GLUSE GPT',version:'3.5',ai:'Google Gemini native API',streaming:true});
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
server.listen(PORT,HOST,()=>console.log(`GLUSE GPT V3.5 Gemini server listening on ${HOST}:${PORT}`));
