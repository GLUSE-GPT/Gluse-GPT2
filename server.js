// GLUSE GPT V3.9 VISION + safer API routing, server-side credits and single-use reward keys.
// Node.js 18+; requires PostgreSQL for real account/credit persistence.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');

const PORT = Number(process.env.PORT || 10000);
const HOST = '0.0.0.0';
const ROOT = __dirname;
const MAX_BODY = 10 * 1024 * 1024;
const MAX_MESSAGES = 150;
const MAX_MESSAGE_CHARS = 500000;
const MAX_TOTAL_CHARS = 1500000;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_IMAGES_PER_MESSAGE = 3;
const INITIAL_CREDITS = 15;
const REWARD_CREDITS = 5;
const MAX_REWARDS_PER_DAY = 5;
const SESSION_DAYS = 14;
const UPSTREAM_TIMEOUT_MS = 120000;
const MIME = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.ico':'image/x-icon'};
const pool = process.env.DATABASE_URL ? new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSLMODE === 'disable' ? false : { rejectUnauthorized: false },
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
}) : null;
let dbReady = false;
const rateLimits = new Map();

function send(res,status,data,type='application/json; charset=utf-8',headers={}){
  if(res.headersSent){if(!res.writableEnded)res.end();return;}
  res.writeHead(status,{'Content-Type':type,'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','Cache-Control':'no-store',...headers});
  res.end(typeof data==='string'?data:JSON.stringify(data));
}
function readBuffer(req,limit=MAX_BODY){
  return new Promise((resolve,reject)=>{
    const chunks=[];let size=0,settled=false;
    req.on('data',chunk=>{
      if(settled)return;
      size+=chunk.length;
      if(size>limit){settled=true;reject(new Error(`Yêu cầu quá lớn (tối đa ${Math.round(limit/1024/1024)} MB).`));req.resume();return;}
      chunks.push(chunk);
    });
    req.on('end',()=>{if(!settled)resolve(Buffer.concat(chunks));});
    req.on('error',err=>{if(!settled)reject(err);});
  });
}
async function readJson(req,limit=MAX_BODY){
  const b=await readBuffer(req,limit);
  try{return JSON.parse(b.toString('utf8')||'{}');}catch(_){throw new Error('JSON không hợp lệ.');}
}
function safeEqualText(a,b){
  const aa=Buffer.from(String(a));const bb=Buffer.from(String(b));
  return aa.length===bb.length&&crypto.timingSafeEqual(aa,bb);
}
function hashToken(value){return crypto.createHash('sha256').update(String(value)).digest('hex');}
function parseCookies(req){
  const out={};
  for(const part of String(req.headers.cookie||'').split(';')){
    const i=part.indexOf('=');if(i<0)continue;
    const k=part.slice(0,i).trim();const v=part.slice(i+1).trim();
    try{out[k]=decodeURIComponent(v);}catch(_){out[k]=v;}
  }
  return out;
}
function cookieHeader(token,maxAge){
  const secure=process.env.COOKIE_SECURE==='0'?'':' Secure;';
  if(!token)return `gluse_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0;${secure}`;
  return `gluse_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge};${secure}`;
}
function deviceIdValid(value){return typeof value==='string'&&/^[a-f0-9]{32,64}$/i.test(value);}
function clientIp(req){return String(req.headers['x-forwarded-for']||req.socket.remoteAddress||'unknown').split(',')[0].trim();}
function limited(req,key,limit=12,windowMs=60000){
  const now=Date.now();const id=key+':'+clientIp(req);let v=rateLimits.get(id);
  if(!v||now-v.start>windowMs){v={start:now,count:0};rateLimits.set(id,v);}v.count++;
  if(rateLimits.size>4000){for(const [k,x] of rateLimits){if(now-x.start>windowMs*2)rateLimits.delete(k);}}
  return v.count<=limit;
}
function vietnamDayStart(){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const p={};for(const x of parts)p[x.type]=x.value;
  return new Date(`${p.year}-${p.month}-${p.day}T00:00:00+07:00`);
}
async function ensureDb(){
  if(!pool)return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS gluse_accounts (
      id UUID PRIMARY KEY,
      username VARCHAR(32) NOT NULL UNIQUE,
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      credits INTEGER NOT NULL DEFAULT 15 CHECK (credits >= 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS gluse_sessions (
      token_hash TEXT PRIMARY KEY,
      account_id UUID NOT NULL REFERENCES gluse_accounts(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS gluse_sessions_account_idx ON gluse_sessions(account_id);
    CREATE TABLE IF NOT EXISTS gluse_reward_jobs (
      state TEXT PRIMARY KEY,
      account_id UUID NOT NULL REFERENCES gluse_accounts(id) ON DELETE CASCADE,
      device_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','expired')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ,
      key_id UUID
    );
    ALTER TABLE gluse_reward_jobs ADD COLUMN IF NOT EXISTS key_id UUID;
    CREATE INDEX IF NOT EXISTS gluse_reward_jobs_daily_idx ON gluse_reward_jobs(account_id,created_at);
    CREATE TABLE IF NOT EXISTS gluse_reward_keys (
      id UUID PRIMARY KEY,
      account_id UUID NOT NULL REFERENCES gluse_accounts(id) ON DELETE CASCADE,
      device_id TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      display_key TEXT NOT NULL,
      credits INTEGER NOT NULL DEFAULT 5,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ
    );
  `);
  dbReady=true;
}
function needDb(res){if(!pool||!dbReady){send(res,503,{error:'Tính năng tài khoản/credit cần DATABASE_URL PostgreSQL được cấu hình trong Render.'});return false;}return true;}
async function currentAccount(req){
  if(!pool||!dbReady)return null;
  const token=parseCookies(req).gluse_session;if(!token||token.length<30)return null;
  const q=await pool.query(`SELECT a.id,a.username,a.credits,s.expires_at FROM gluse_sessions s JOIN gluse_accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>NOW()`,[hashToken(token)]);
  return q.rowCount?q.rows[0]:null;
}
async function createSession(accountId,res){
  const token=crypto.randomBytes(32).toString('base64url');
  const expires=new Date(Date.now()+SESSION_DAYS*86400000);
  await pool.query('INSERT INTO gluse_sessions(token_hash,account_id,expires_at) VALUES($1,$2,$3)',[hashToken(token),accountId,expires]);
  res.setHeader('Set-Cookie',cookieHeader(token,SESSION_DAYS*86400));
}
function passwordHash(password,salt){return crypto.scryptSync(password,salt,64).toString('hex');}
function apiKeyMissing(res){return send(res,503,{error:'Thiếu GEMINI_API_KEY trong Render → Environment.'});}
function imageToPart(image,total){
  if(!image||typeof image!=='object')throw new Error('Dữ liệu ảnh không hợp lệ.');
  let mime=String(image.mimeType||image.mime_type||'').toLowerCase();
  let data=String(image.data||'');
  if(data.startsWith('data:')){
    const match=data.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
    if(!match)throw new Error('Ảnh chỉ hỗ trợ JPG, PNG hoặc WebP.');
    mime=match[1].toLowerCase();data=match[2];
  }
  if(!['image/jpeg','image/png','image/webp'].includes(mime))throw new Error('Ảnh chỉ hỗ trợ JPG, PNG hoặc WebP.');
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(data)||data.length<16)throw new Error('Dữ liệu ảnh bị lỗi.');
  const bytes=Buffer.from(data,'base64');
  if(bytes.length>MAX_IMAGE_BYTES)throw new Error('Mỗi ảnh tối đa 3 MB.');
  total.bytes+=bytes.length;
  if(total.bytes>MAX_TOTAL_IMAGE_BYTES)throw new Error('Tổng ảnh trong một câu hỏi tối đa 6 MB.');
  return {inline_data:{mime_type:mime,data}};
}
function geminiContents(input){
  const system=[],contents=[];let total=0;const imageTotal={bytes:0};
  for(const m of input){
    const role=m&&m.role;
    const content=String(m&&m.content!=null?m.content:'');
    if(content.length>MAX_MESSAGE_CHARS)throw new Error('Một tin nhắn vượt giới hạn 500.000 ký tự.');
    total+=content.length;
    if(total>MAX_TOTAL_CHARS)throw new Error('Tổng nội dung hội thoại vượt giới hạn 1.500.000 ký tự.');
    if(role==='system'){if(content)system.push(content);continue;}
    if(role!=='user'&&role!=='assistant')continue;
    const mapped=role==='assistant'?'model':'user';
    const parts=[];
    if(content)parts.push({text:content});
    const images=Array.isArray(m&&m.images)?m.images:[];
    if(images.length>MAX_IMAGES_PER_MESSAGE)throw new Error('Mỗi tin nhắn tối đa 3 ảnh.');
    if(images.length&&role!=='user')throw new Error('Chỉ có thể đính kèm ảnh trong tin nhắn người dùng.');
    for(const image of images)parts.push(imageToPart(image,imageTotal));
    if(!parts.length)continue;
    const last=contents[contents.length-1];
    if(last&&last.role===mapped)last.parts.push(...parts);
    else contents.push({role:mapped,parts});
  }
  return {contents,systemInstruction:system.length?{parts:[{text:system.join('\n\n')}]}:undefined};
}
function sseChunk(text){return 'data: '+JSON.stringify({choices:[{index:0,delta:{content:text},finish_reason:null}]})+'\n\n';}
function sseError(message){return 'data: '+JSON.stringify({error:{message}})+'\n\n';}
function errorMessage(data,status){
  const raw=data&&data.error&&data.error.message?String(data.error.message):'';
  if(status===400)return 'Gemini từ chối yêu cầu (400). Có thể ảnh/nội dung hoặc tham số không hợp lệ. '+raw.slice(0,260);
  if(status===401)return 'Gemini API key không hợp lệ. Kiểm tra GEMINI_API_KEY trong Render → Environment.';
  if(status===403)return 'Gemini từ chối quyền truy cập (403). Kiểm tra key và quyền Gemini API của project.';
  if(status===404)return 'Không tìm thấy model Gemini (404). Kiểm tra tên model trong Environment.';
  if(status===429)return 'Gemini đang giới hạn lượt gọi (429). Chờ một chút rồi thử lại.';
  return raw.slice(0,350)||`Gemini API trả về HTTP ${status}.`;
}
async function refundCredit(accountId){try{await pool.query('UPDATE gluse_accounts SET credits=credits+1 WHERE id=$1',[accountId]);}catch(err){console.error('Credit refund failed:',err.message);}}
async function chat(req,res){
  if(!limited(req,'chat',30,60000))return send(res,429,{error:'Bạn gửi yêu cầu quá nhanh. Hãy chờ một phút rồi thử lại.'});
  if(!pool||!dbReady)return send(res,503,{error:'GLUSE credit system chưa được cấu hình cơ sở dữ liệu.'});
  const account=await currentAccount(req);if(!account)return send(res,401,{error:'Bạn cần đăng nhập để sử dụng AI.'});
  const apiKey=String(process.env.GEMINI_API_KEY||'').trim();if(!apiKey)return apiKeyMissing(res);
  let body;try{body=await readJson(req);}catch(err){return send(res,400,{error:err.message||'Request không hợp lệ.'});}
  if(!Array.isArray(body.messages)||!body.messages.length||body.messages.length>MAX_MESSAGES)return send(res,400,{error:`Danh sách tin nhắn không hợp lệ (tối đa ${MAX_MESSAGES} tin).`});
  const mode=['fast','smart','deep'].includes(body.mode)?body.mode:'smart';
  const defaults={fast:['gemini-3.5-flash-lite','gemini-3.8-flash'],smart:['gemini-3.8-flash','gemini-3.5-flash-lite'],deep:['gemini-3.8-flash','gemini-3.5-flash-lite']};
  const override=String(process.env['GEMINI_MODEL_'+mode.toUpperCase()]||'').trim();
  const models=override?[override,...defaults[mode].filter(x=>x!==override)]:defaults[mode];
  const config={fast:{temperature:0.35,maxOutputTokens:16384},smart:{temperature:0.5,maxOutputTokens:32768},deep:{temperature:0.55,maxOutputTokens:65536}}[mode];
  const systemMode={fast:'Bạn đang ở chế độ Nhanh. Trả lời trực tiếp, súc tích, ưu tiên kết quả.',smart:'Bạn đang ở chế độ Thông minh. Cân bằng độ chính xác, chiều sâu và sự súc tích.',deep:'Bạn đang ở chế độ Chuyên sâu. Phân tích kỹ, chia bước rõ ràng, kiểm tra giả định. Với yêu cầu code, cố gắng cung cấp nội dung đầy đủ trong giới hạn đầu ra.'};
  let mapped;try{mapped=geminiContents(body.messages);}catch(err){return send(res,413,{error:err.message});}
  if(!mapped.contents.length)return send(res,400,{error:'Không tìm thấy tin nhắn người dùng hợp lệ.'});
  if(mapped.systemInstruction)mapped.systemInstruction.parts[0].text+='\n\n'+systemMode[mode];else mapped.systemInstruction={parts:[{text:systemMode[mode]}]};
  const debit=await pool.query('UPDATE gluse_accounts SET credits=credits-1 WHERE id=$1 AND credits>0 RETURNING credits',[account.id]);
  if(!debit.rowCount)return send(res,402,{error:'Bạn đã hết credit. Hãy nhập key hoặc kiếm thêm credit.',credits:0});
  const remaining=debit.rows[0].credits;
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),UPSTREAM_TIMEOUT_MS);
  let clientClosed=false;
  res.on('close',()=>{if(!res.writableEnded){clientClosed=true;controller.abort();}});
  let charged=true;
  try{
    let upstream=null,selectedModel='',lastError='';
    for(const model of models){
      const url=`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
      try{upstream=await fetch(url,{method:'POST',headers:{'x-goog-api-key':apiKey,'Content-Type':'application/json'},body:JSON.stringify({contents:mapped.contents,systemInstruction:mapped.systemInstruction,generationConfig:{temperature:config.temperature,maxOutputTokens:config.maxOutputTokens}}),signal:controller.signal});}
      catch(err){lastError='Không kết nối được Gemini API: '+(err.message||'lỗi mạng');break;}
      if(upstream.ok){selectedModel=model;break;}
      let data={};try{data=await upstream.json();}catch(_){}
      lastError=errorMessage(data,upstream.status);
      if(![404,429,500,502,503,504].includes(upstream.status)){await refundCredit(account.id);charged=false;return send(res,upstream.status,{error:lastError});}
      upstream=null;
    }
    if(!upstream){await refundCredit(account.id);charged=false;return send(res,502,{error:lastError||'Các model Gemini hiện không khả dụng. Thử lại sau.'});}
    if(!upstream.body){await refundCredit(account.id);charged=false;return send(res,502,{error:'Gemini không trả về luồng dữ liệu.'});}
    res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no','X-Content-Type-Options':'nosniff','X-GLUSE-Model':selectedModel,'X-GLUSE-Credits':String(remaining)});
    const reader=upstream.body.getReader(),decoder=new TextDecoder();let buffer='';
    try{
      while(true){const part=await reader.read();if(part.done)break;buffer+=decoder.decode(part.value,{stream:true});const lines=buffer.split('\n');buffer=lines.pop()||'';
        for(const line of lines){const trimmed=line.trim();if(!trimmed.startsWith('data:'))continue;const payload=trimmed.slice(5).trim();if(!payload||payload==='[DONE]')continue;let data;try{data=JSON.parse(payload);}catch(_){continue;}
          if(data.error){const msg=String(data.error.message||'Gemini streaming error').slice(0,350);if(!res.writableEnded)res.write(sseError(msg));continue;}
          const parts=data.candidates&&data.candidates[0]&&data.candidates[0].content&&data.candidates[0].content.parts;
          if(Array.isArray(parts))for(const p of parts)if(typeof p.text==='string'&&p.text){if(!res.write(sseChunk(p.text)))await new Promise(resolve=>res.once('drain',resolve));}
        }
      }
      if(buffer.trim().startsWith('data:')){try{const data=JSON.parse(buffer.trim().slice(5).trim());const parts=data.candidates&&data.candidates[0]&&data.candidates[0].content&&data.candidates[0].content.parts;if(Array.isArray(parts))for(const p of parts)if(typeof p.text==='string'&&p.text)res.write(sseChunk(p.text));}catch(_) {}}
      if(!res.writableEnded){res.write('data: [DONE]\n\n');res.end();}
    }finally{reader.releaseLock();}
  }catch(err){
    if(controller.signal.aborted){if(!res.headersSent){await refundCredit(account.id);charged=false;if(!clientClosed)return send(res,504,{error:'Gemini phản hồi quá lâu hoặc kết nối bị ngắt. Thử lại nhé.'});}return;}
    const msg='Lỗi kết nối Gemini: '+String(err&&err.message||'không xác định').slice(0,240);
    if(!res.headersSent){await refundCredit(account.id);charged=false;return send(res,502,{error:msg});}
    if(!res.writableEnded){res.write(sseError(msg));res.end();}
  }finally{clearTimeout(timeout);if(!charged)console.log('Credit refunded for failed request:',account.id);}
}
async function authRoute(req,res,pathname){
  if(!needDb(res))return true;
  if(req.method==='POST'&&pathname==='/api/auth/register'){
    if(!limited(req,'register',5,3600000))return send(res,429,{error:'Bạn thao tác quá nhanh. Thử lại sau.'}),true;
    let b;try{b=await readJson(req,16*1024);}catch(e){send(res,400,{error:e.message});return true;}
    const username=String(b.username||'').trim().toLowerCase();const password=String(b.password||'');
    if(!/^[a-z0-9_]{3,24}$/.test(username))return send(res,400,{error:'Tên tài khoản phải dài 3–24 ký tự, chỉ gồm chữ thường, số và dấu _. '}),true;
    if(password.length<8||password.length>128)return send(res,400,{error:'Mật khẩu cần từ 8 đến 128 ký tự.'}),true;
    const salt=crypto.randomBytes(16).toString('hex');const digest=passwordHash(password,salt);const id=crypto.randomUUID();
    try{await pool.query('INSERT INTO gluse_accounts(id,username,password_salt,password_hash,credits) VALUES($1,$2,$3,$4,$5)',[id,username,salt,digest,INITIAL_CREDITS]);await createSession(id,res);return send(res,201,{ok:true,account:{username,credits:INITIAL_CREDITS}}),true;}
    catch(e){if(e.code==='23505')return send(res,409,{error:'Tên tài khoản đã được sử dụng.'}),true;console.error('Register:',e.message);return send(res,500,{error:'Không tạo được tài khoản lúc này.'}),true;}
  }
  if(req.method==='POST'&&pathname==='/api/auth/login'){
    if(!limited(req,'login',10,600000))return send(res,429,{error:'Đăng nhập quá nhiều lần. Thử lại sau.'}),true;
    let b;try{b=await readJson(req,16*1024);}catch(e){send(res,400,{error:e.message});return true;}
    const username=String(b.username||'').trim().toLowerCase();const password=String(b.password||'');
    if(password.length<1||password.length>128)return send(res,400,{error:'Mật khẩu không hợp lệ.'}),true;
    const q=await pool.query('SELECT id,username,password_salt,password_hash,credits FROM gluse_accounts WHERE username=$1',[username]);
    if(!q.rowCount)return send(res,401,{error:'Tên tài khoản hoặc mật khẩu không đúng.'}),true;
    const a=q.rows[0];const digest=passwordHash(password,a.password_salt);
    if(!safeEqualText(digest,a.password_hash))return send(res,401,{error:'Tên tài khoản hoặc mật khẩu không đúng.'}),true;
    await createSession(a.id,res);return send(res,200,{ok:true,account:{username:a.username,credits:a.credits}}),true;
  }
  if(req.method==='POST'&&pathname==='/api/auth/logout'){
    const token=parseCookies(req).gluse_session;if(token)await pool.query('DELETE FROM gluse_sessions WHERE token_hash=$1',[hashToken(token)]);
    res.setHeader('Set-Cookie',cookieHeader('',0));send(res,200,{ok:true});return true;
  }
  if(req.method==='GET'&&pathname==='/api/account/me'){
    const a=await currentAccount(req);if(!a)return send(res,401,{error:'Bạn chưa đăng nhập.'}),true;
    const count=await pool.query(`SELECT COUNT(*)::int AS used FROM gluse_reward_jobs WHERE account_id=$1 AND created_at >= $2`,[a.id,vietnamDayStart()]);
    return send(res,200,{ok:true,account:{username:a.username,credits:a.credits},rewardsToday:count.rows[0].used,rewardsDailyLimit:MAX_REWARDS_PER_DAY}),true;
  }
  return false;
}
async function rewardRoute(req,res,pathname,url){
  if(!needDb(res))return true;
  if(req.method==='POST'&&pathname==='/api/rewards/start'){
    const a=await currentAccount(req);if(!a)return send(res,401,{error:'Bạn cần đăng nhập.'}),true;
    let b;try{b=await readJson(req,16*1024);}catch(e){send(res,400,{error:e.message});return true;}
    if(!deviceIdValid(b.deviceId))return send(res,400,{error:'Mã thiết bị không hợp lệ.'}),true;
    const link=String(process.env.REWARD_LINK_URL||'').trim();const secret=String(process.env.REWARD_WEBHOOK_SECRET||'').trim();
    if(!link||!secret)return send(res,503,{error:'Chưa cấu hình nhà cung cấp nhiệm vụ thưởng: cần REWARD_LINK_URL và REWARD_WEBHOOK_SECRET.'}),true;
    let target;try{target=new URL(link);}catch(_){return send(res,500,{error:'REWARD_LINK_URL không hợp lệ.'}),true;}
    if(target.protocol!=='https:')return send(res,500,{error:'REWARD_LINK_URL phải dùng HTTPS.'}),true;
    const dayStart=vietnamDayStart();const state=crypto.randomBytes(24).toString('hex');
    const client=await pool.connect();let usedToday=0;
    try{
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[a.id]);
      const count=await client.query('SELECT COUNT(*)::int AS used FROM gluse_reward_jobs WHERE account_id=$1 AND created_at >= $2',[a.id,dayStart]);
      usedToday=count.rows[0].used;
      if(usedToday>=MAX_REWARDS_PER_DAY){await client.query('ROLLBACK');return send(res,429,{error:'Bạn đã dùng hết 5 lượt kiếm credit hôm nay.'}),true;}
      await client.query('INSERT INTO gluse_reward_jobs(state,account_id,device_id,status) VALUES($1,$2,$3,\'pending\')',[state,a.id,b.deviceId]);
      await client.query('COMMIT');
    }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
    const param=String(process.env.REWARD_STATE_PARAM||'subid');target.searchParams.set(param,state);
    const appUrl=String(process.env.APP_PUBLIC_URL||'').trim();
    if(appUrl){try{const back=new URL('/',appUrl);back.searchParams.set('gluse_reward',state);target.searchParams.set(String(process.env.REWARD_RETURN_PARAM||'return_url'),back.toString());}catch(_) {}}
    return send(res,200,{ok:true,url:target.toString(),state,remainingToday:MAX_REWARDS_PER_DAY-usedToday-1}),true;
  }
  if(req.method==='GET'&&pathname==='/api/rewards/status'){
    const a=await currentAccount(req);if(!a)return send(res,401,{error:'Bạn cần đăng nhập.'}),true;
    const state=String(url.searchParams.get('state')||'');if(!/^[a-f0-9]{48}$/.test(state))return send(res,400,{error:'Mã nhiệm vụ không hợp lệ.'}),true;
    const q=await pool.query(`SELECT j.status,k.display_key,k.expires_at,k.used_at FROM gluse_reward_jobs j LEFT JOIN gluse_reward_keys k ON k.id=j.key_id WHERE j.state=$1 AND j.account_id=$2`,[state,a.id]);
    if(!q.rowCount)return send(res,404,{error:'Không tìm thấy nhiệm vụ.'}),true;
    const row=q.rows[0];return send(res,200,{ok:true,status:row.status,key:row.display_key&& !row.used_at && new Date(row.expires_at)>new Date()?row.display_key:null}),true;
  }
  if(req.method==='POST'&&pathname==='/api/rewards/provider-callback'){
    const secret=String(process.env.REWARD_WEBHOOK_SECRET||'').trim();if(!secret)return send(res,503,{error:'Reward webhook chưa được cấu hình.'}),true;
    let raw;try{raw=await readBuffer(req,64*1024);}catch(e){send(res,400,{error:e.message});return true;}
    const supplied=String(req.headers['x-gluse-signature']||'');const expected='sha256='+crypto.createHmac('sha256',secret).update(raw).digest('hex');
    if(!safeEqualText(supplied,expected))return send(res,401,{error:'Chữ ký webhook không hợp lệ.'}),true;
    let b;try{b=JSON.parse(raw.toString('utf8'));}catch(_){return send(res,400,{error:'JSON webhook không hợp lệ.'}),true;}
    const state=String(b.state||b.subid||'');if(!/^[a-f0-9]{48}$/.test(state)||b.status!=='completed')return send(res,400,{error:'Thiếu state hoặc trạng thái chưa hoàn tất.'}),true;
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const job=await client.query('SELECT state,account_id,device_id,status,created_at FROM gluse_reward_jobs WHERE state=$1 FOR UPDATE',[state]);
      if(!job.rowCount){await client.query('ROLLBACK');return send(res,404,{error:'Không tìm thấy yêu cầu thưởng.'}),true;}
      if(job.rows[0].status==='completed'){await client.query('COMMIT');return send(res,200,{ok:true,duplicate:true}),true;}
      if(job.rows[0].status!=='pending'||Date.now()-new Date(job.rows[0].created_at).getTime()>60*60*1000){await client.query('ROLLBACK');return send(res,410,{error:'Yêu cầu thưởng đã hết hạn.'}),true;}
      const display='GLUSE-'+crypto.randomBytes(8).toString('hex').toUpperCase();const keyId=crypto.randomUUID();
      await client.query('INSERT INTO gluse_reward_keys(id,account_id,device_id,key_hash,display_key,credits,expires_at) VALUES($1,$2,$3,$4,$5,$6,NOW()+INTERVAL \'30 minutes\')',[keyId,job.rows[0].account_id,job.rows[0].device_id,hashToken(display),display,REWARD_CREDITS]);
      await client.query('UPDATE gluse_reward_jobs SET status=\'completed\',completed_at=NOW(),key_id=$2 WHERE state=$1',[state,keyId]);
      await client.query('COMMIT');return send(res,200,{ok:true}),true;
    }catch(e){await client.query('ROLLBACK');console.error('Reward callback:',e.message);return send(res,500,{error:'Không hoàn tất được phần thưởng.'}),true;}finally{client.release();}
  }
  if(req.method==='POST'&&pathname==='/api/keys/redeem'){
    const a=await currentAccount(req);if(!a)return send(res,401,{error:'Bạn cần đăng nhập.'}),true;
    let b;try{b=await readJson(req,16*1024);}catch(e){send(res,400,{error:e.message});return true;}
    const key=String(b.key||'').trim().toUpperCase();const deviceId=String(b.deviceId||'');
    if(!/^GLUSE-[A-F0-9]{16}$/.test(key)||!deviceIdValid(deviceId))return send(res,400,{error:'Key hoặc mã thiết bị không hợp lệ.'}),true;
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const q=await client.query('SELECT id,device_id,credits,expires_at,used_at FROM gluse_reward_keys WHERE key_hash=$1 AND account_id=$2 FOR UPDATE',[hashToken(key),a.id]);
      if(!q.rowCount){await client.query('ROLLBACK');return send(res,404,{error:'Key không tồn tại hoặc không thuộc tài khoản này.'}),true;}
      const r=q.rows[0];
      if(r.used_at){await client.query('ROLLBACK');return send(res,409,{error:'Key này đã được sử dụng.'}),true;}
      if(new Date(r.expires_at)<new Date()){await client.query('ROLLBACK');return send(res,410,{error:'Key đã hết hạn. Hãy kiếm key mới.'}),true;}
      if(!safeEqualText(r.device_id,deviceId)){await client.query('ROLLBACK');return send(res,403,{error:'Key đã được gắn với thiết bị khác.'}),true;}
      await client.query('UPDATE gluse_reward_keys SET used_at=NOW() WHERE id=$1',[r.id]);
      const balance=await client.query('UPDATE gluse_accounts SET credits=credits+$2 WHERE id=$1 RETURNING credits',[a.id,r.credits]);
      await client.query('COMMIT');return send(res,200,{ok:true,added:r.credits,credits:balance.rows[0].credits}),true;
    }catch(e){await client.query('ROLLBACK');console.error('Redeem:',e.message);return send(res,500,{error:'Không kiểm tra được key.'}),true;}finally{client.release();}
  }
  return false;
}
const server=http.createServer(async(req,res)=>{
  let url;try{url=new URL(req.url,`http://${req.headers.host||'localhost'}`);}catch(_){return send(res,400,{error:'URL không hợp lệ.'});}
  // Check browser origin before every state-changing API route (including chat).
  // Provider callbacks are authenticated separately with an HMAC signature.
  if(url.pathname.startsWith('/api/')&&url.pathname!=='/api/rewards/provider-callback'&&req.headers.origin){
    const configured=String(process.env.APP_PUBLIC_URL||'').trim();
    if(configured){let expectedOrigin='';try{expectedOrigin=new URL(configured).origin;}catch(_){return send(res,503,{error:'APP_PUBLIC_URL không hợp lệ trong Render Environment.'});}
      if(req.headers.origin!==expectedOrigin)return send(res,403,{error:'Origin không hợp lệ.'});}
  }
  if(req.method==='GET'&&url.pathname==='/health')return send(res,200,{ok:true,app:'GLUSE GPT',version:'3.9',ai:'Google Gemini API',vision:true,credits:!!(pool&&dbReady),limits:{bodyBytes:MAX_BODY,messages:MAX_MESSAGES,messageChars:MAX_MESSAGE_CHARS,totalChars:MAX_TOTAL_CHARS,imageBytes:MAX_IMAGE_BYTES,totalImageBytes:MAX_TOTAL_IMAGE_BYTES,imagesPerMessage:MAX_IMAGES_PER_MESSAGE,chatRequestsPerMinute:30}});
  if(req.method==='POST'&&url.pathname==='/api/chat')return chat(req,res).catch(e=>{console.error('Chat route:',e.message);send(res,500,{error:'Lỗi máy chủ khi xử lý chat.'});});
  if(url.pathname.startsWith('/api/auth/')||url.pathname==='/api/account/me'){
    try{if(await authRoute(req,res,url.pathname))return;}catch(e){console.error('Auth route:',e.message);return send(res,500,{error:'Lỗi tài khoản.'});}
  }
  if(url.pathname.startsWith('/api/rewards/')||url.pathname==='/api/keys/redeem'){
    try{if(await rewardRoute(req,res,url.pathname,url))return;}catch(e){console.error('Reward route:',e.message);return send(res,500,{error:'Lỗi hệ thống credit.'});}
  }
  if(url.pathname.startsWith('/api/'))return send(res,404,{error:'API route không tồn tại.'});
  if(req.method!=='GET'&&req.method!=='HEAD')return send(res,405,{error:'Method not allowed.'});
  let pathname;try{pathname=decodeURIComponent(url.pathname);}catch(_){return send(res,400,'Bad path','text/plain; charset=utf-8');}
  if(pathname==='/')pathname='/index.html';
  const file=path.resolve(ROOT,'.'+pathname);
  if(!file.startsWith(ROOT+path.sep)&&file!==path.join(ROOT,'index.html'))return send(res,403,'Forbidden','text/plain; charset=utf-8');
  fs.stat(file,(err,stat)=>{
    if(err||!stat.isFile())return send(res,404,'Not found','text/plain; charset=utf-8');
    res.writeHead(200,{'Content-Type':MIME[path.extname(file).toLowerCase()]||'application/octet-stream','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','X-Frame-Options':'DENY','Permissions-Policy':'camera=(), microphone=(), geolocation=()','Cache-Control':path.extname(file)==='.html'?'no-cache':'public, max-age=300'});
    if(req.method==='HEAD')return res.end();fs.createReadStream(file).pipe(res);
  });
});
(async()=>{
  try{if(pool){await ensureDb();console.log('GLUSE PostgreSQL ready.');}else console.warn('DATABASE_URL missing: credit and account APIs are disabled.');}
  catch(e){console.error('Database initialization failed:',e.message);process.exit(1);}
  server.listen(PORT,HOST,()=>console.log(`GLUSE GPT V3.9 listening on ${HOST}:${PORT}`));
})();
