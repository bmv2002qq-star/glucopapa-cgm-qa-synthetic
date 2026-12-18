// Exact candidate and driver from Git commit 74ec36c; only synthetic data.
const qaCandidate=(()=>{
// Cloudflare Worker • ES module • GlucoPapa CGM Gateway 1.9.4
const MAX=5*1024*1024, UID='CTiS5NH3f4Z4ma0dWUuqfP1cmMc2';
const reply=(data,status=200,retryAfter=null)=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...(retryAfter?{'Retry-After':String(retryAfter)}:{})}});
function fail(status,error){throw Object.assign(new Error(error),{status,safe:true})}
let cache;
async function valid(req,env){
  const v=req.headers.get('api-secret')||'';
  if(!env.CGM_UPLOAD_SECRET || !/^[a-f0-9]{40}$/i.test(v))return false;
  const a=new Uint8Array(await crypto.subtle.digest('SHA-1',new TextEncoder().encode(env.CGM_UPLOAD_SECRET)));
  const b=Uint8Array.from(v.match(/../g),h=>parseInt(h,16));
  if(crypto.subtle.timingSafeEqual)return crypto.subtle.timingSafeEqual(a,b);
  let diff=0;
  for(let i=0;i<20;i++)diff|=a[i]^b[i];
  return diff===0;
}
async function read(req){
  if(Number(req.headers.get('content-length'))>MAX)fail(413,'body_too_large');
  if(!req.body)fail(400,'empty_body');
  const reader=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let size=0,raw='';
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>MAX){reader.cancel().catch(()=>{});fail(413,'body_too_large')}
      raw+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(raw+decoder.decode());
  }catch(e){if(e.safe)throw e;fail(400,'invalid_json')}
}
// Explicit manual mode works on older Cloudflare compatibility dates.
// Never forward Firebase credentials or bearer tokens to a redirect target.
function queryInt(params,name,defaultValue,min,max){
  const all=params.getAll(name);
  if(!all.length)return defaultValue;
  if(all.length!==1||!/^\d+$/.test(all[0]))fail(400,'invalid_'+name);
  const v=Number(all[0]);
  if(!Number.isSafeInteger(v)||v<min||v>max)fail(400,'invalid_'+name);
  return v;
}
// Persistent D1 operations. No network calls to Firebase on upload/read routes.
const VERSION='1.9.4', MIN_DATE=946684800000, HOUR=3600000;
const ARCHIVE_READ_CAP=5000, ARCHIVE_WRITE_CAP=2500, IMPORT_READ_CAP=4000;
const ARCHIVE_BATCH=100, IMPORT_BATCH=200;
function db(env){
  if(!env.CGM_DB||typeof env.CGM_DB.batch!=='function')fail(503,'d1_binding_missing');
  return env.CGM_DB;
}
function st(d,sql,...args){return d.prepare(sql).bind(...args)}
function checked(r){
  if(!r||r.success!==true||!Array.isArray(r.results))fail(503,'d1_result_invalid');
  return r;
}
async function batch(d,statements,s){
  let result;
  try{result=await d.batch(statements)}
  catch(e){
    const msg = String(e?.message || '');
    const reason = /too many|limit|quota/i.test(msg) ? 'limit_or_quota'
      : /constraint/i.test(msg) ? 'constraint'
      : /timeout/i.test(msg) ? 'timeout'
      : /locked|busy/i.test(msg) ? 'busy_or_locked'
      : /no such|syntax error/i.test(msg) ? 'schema_or_sql'
      : 'other';
    console.error(JSON.stringify({
      version: VERSION, stage: 'd1_batch_error', reason,
      statements: statements.length, operation: s?.stage || 'unknown'
    }));
    fail(503,'d1_unavailable');
  }
  if(!Array.isArray(result)||result.length!==statements.length)fail(503,'d1_result_invalid');
  for(const r of result){
    checked(r);
    if(s){s.d1RowsRead+=Number(r.meta?.rows_read)||0;s.d1RowsWritten+=Number(r.meta?.rows_written)||0;}
  }
  return result;
}
async function run(d,stmt,s){return (await batch(d,[stmt],s))[0].results}
async function control(d,s){
  const [r]=await run(d,st(d,'SELECT * FROM cgm_control WHERE id=1'),s);
  if(!r||r.schema_version!==193)fail(503,'d1_schema_missing');
  return r;
}
function jsonRows(rows){return JSON.stringify(rows.map(r=>[r.date,r.sgv]))}
const INSERT_VALUES=`INSERT INTO cgm_observations(date,sgv)
 SELECT CAST(json_extract(value,'$[0]') AS INTEGER),CAST(json_extract(value,'$[1]') AS INTEGER)
 FROM json_each(?) WHERE 1 ON CONFLICT(date,sgv) DO NOTHING RETURNING date,sgv`;
const CHECK_VALUES=`SELECT p.date,p.sgv,p.disputed,p.archive_state,o.sgv AS observed_sgv
 FROM json_each(?) j JOIN cgm_observations o
 ON o.date=CAST(json_extract(j.value,'$[0]') AS INTEGER)
 AND o.sgv=CAST(json_extract(j.value,'$[1]') AS INTEGER)
 JOIN cgm_points p ON p.date=o.date`;
const MARK_ARCHIVED=`UPDATE cgm_points SET archive_state=1
 WHERE archive_state=0 AND disputed=0 AND date IN (SELECT CAST(json_extract(value,'$[0]') AS INTEGER) FROM json_each(?)) AND EXISTS
 (SELECT 1 FROM json_each(?) AS j WHERE CAST(json_extract(j.value,'$[0]') AS INTEGER)=cgm_points.date
 AND CAST(json_extract(j.value,'$[1]') AS INTEGER)=cgm_points.sgv)`;
function keyOf(r){return r.date+':'+r.sgv}
async function insertObservations(d,rows,s,markArchive=false,extra=[]){
  if(!rows.length&&!extra.length)return {inserted:[],states:[]};
  // For migrations an authoritative exact Firestore value can be marked archived.
  // Every observation and its projection commit as one D1 batch.
  const payload=jsonRows(rows);
  const stmts=[st(d,INSERT_VALUES,payload),st(d,CHECK_VALUES,payload)];
  if(markArchive)stmts.push(st(d,MARK_ARCHIVED,payload,payload));
  stmts.push(...extra);
  const [added,checkedRows]=await batch(d,stmts,s);
  const states=checkedRows.results;
  if(states.length!==rows.length)fail(503,'d1_unverified_observations');
  const matched=new Set(states.map(r=>r.date+':'+r.observed_sgv));
  if(matched.size!==rows.length||rows.some(r=>!matched.has(keyOf(r))))fail(503,'d1_unverified_observations');
  return {inserted:added.results,states};
}
function stats(stage='request'){
  return {stage,received:0,saved:0,verified:0,repeated:0,conflicts:0,disputedValues:0,
    isolated:0,isolatedVerified:0,receiptHits:0,firestoreReadRequested:0,
    firestoreWriteRequested:0,firestoreQueries:0,d1RowsRead:0,d1RowsWritten:0};
}
function decodeUpload(data,s){
  const rows=Array.isArray(data)?data:[data];
  s.received=rows.length;
  if(!rows.length)fail(400,'empty_batch');
  if(rows.length>20000)fail(413,'too_many_readings');
  const distinct=new Map(),maxDate=Date.now()+300000;
  for(const e of rows){
    if(e?.type!=='sgv'||!Number.isSafeInteger(e.sgv)||e.sgv<1||e.sgv>1000||
      !Number.isSafeInteger(e.date)||e.date<MIN_DATE||e.date>maxDate)fail(422,'invalid_reading');
    const r={date:e.date,sgv:e.sgv},k=keyOf(r);
    if(distinct.has(k))s.repeated++;
    else distinct.set(k,r);
  }
  return [...distinct.values()];
}
async function ingest(req,env,s){
  s.stage='parse';
  const rows=decodeUpload(await read(req),s);
  s.stage='d1_store';
  const d=db(env);
  await control(d,s);
  if(readyInbox(env))return viaInbox(d,rows,env,s);
  if(admitInbox(env))fail(503,'inbox_schema_not_enabled');
  const {inserted,states}=await insertObservations(d,rows,s);
  const newest=new Set(inserted.map(keyOf)),disputed=new Set();
  for(const r of states){
    const fresh=newest.has(r.date+':'+r.observed_sgv);
    if(r.disputed){
      disputed.add(r.date);s.disputedValues++;
      if(fresh)s.isolated++;else s.isolatedVerified++;
    }else if(fresh)s.saved++;else s.verified++;
  }
  s.conflicts=disputed.size;
  s.receiptHits=s.verified+s.isolatedVerified;
  if(s.saved+s.verified+s.isolated+s.isolatedVerified+s.repeated!==s.received)fail(503,'d1_count_mismatch');
  s.stage='complete';
  return reply({ok:true,version:VERSION,storage:'D1',archive:'asynchronous',reviewRequired:s.conflicts>0,
    ...s,duplicates:s.repeated+s.verified+s.isolatedVerified});
}
async function handle(req,env,s){
 const path=new URL(req.url).pathname;
 if(req.method!=='POST'||path!=='/api/v1/entries')fail(404,'Not found');
 if(!await valid(req,env))return reply({error:'Unauthorized'},401);
 return ingest(req,env,s);
}
const readyInbox=env=>env.CGM_INBOX_SCHEMA==="1";
const admitInbox=env=>env.CGM_INBOX_ADMISSION==="1";
const inboxGuard=(d,env)=>st(d,readyInbox(env)?"SELECT MAX(hi) AS hi FROM cgm_inbox WHERE done IS NULL":"SELECT NULL AS hi");
const exactSql="SELECT count(*) FROM ("+CHECK_VALUES+") WHERE disputed=1 OR sgv=observed_sgv";
const assertSql=cond=>"SELECT CASE WHEN "+cond+" THEN 1 ELSE abs(-9223372036854775808) END";
const DIRECT_SQL=INSERT_VALUES.replace("WHERE 1","WHERE (SELECT token FROM cgm_inbox_budget WHERE id=1)=?");
async function tryDirect(d,rows,s){
 const now=Date.now(), m=Math.floor(now/60000);
 if(rows.length>2||rows.some(r=>r.date<now-300000||r.date>now+300000))return false;
 const token=crypto.randomUUID(), p=jsonRows(rows);
 const reserve=st(d,`WITH r AS (SELECT CAST(? AS INTEGER) AS m,CAST(? AS INTEGER) AS n)
 UPDATE cgm_inbox_budget SET token=?,minute=m,min_count=(CASE WHEN m=minute THEN min_count ELSE 0 END)+n,
 day_count=(CASE WHEN m/1440=minute/1440 THEN day_count ELSE 0 END)+n FROM r
 WHERE id=1 AND m>=minute AND (CASE WHEN m=minute THEN min_count ELSE 0 END)+n<=2
 AND (CASE WHEN m/1440=minute/1440 THEN day_count ELSE 0 END)+n<=2880
 RETURNING id`,m,rows.length,token);
 const onlyReserved=()=>st(d,DIRECT_SQL,p,token);
 const proof=st(d,assertSql("(SELECT token FROM cgm_inbox_budget WHERE id=1)<>? OR ("+exactSql+")=?"),token,p,rows.length);
 const [r,a]=await batch(d,[reserve,onlyReserved(),proof],s);
 if(!r.results.length)return false;
 s.saved=a.results.length;s.verified=rows.length-s.saved;
 return true;
}
function canonicalInboxEncoding(rows,pack){
 const order=(a,b)=>b.date-a.date||a.sgv-b.sgv;
 let forward=true,reverse=true;
 for(let i=1;i<rows.length&&(forward||reverse);i++){
   const step=order(rows[i-1],rows[i]);
   if(step>0)forward=false;else if(step<0)reverse=false;
 }
 const sorted=forward?rows:reverse?[...rows].reverse():[...rows].sort(order);
 if(!pack||sorted.length<=200)return {sorted,flat:jsonRows(sorted),chunks:null};
 const chunks=[];
 for(let i=0;i<sorted.length;i+=200)chunks.push(jsonRows(sorted.slice(i,i+200)));
 return {sorted,flat:'['+chunks.map(x=>x.slice(1,-1)).join(',')+']',chunks};
}
async function viaInbox(d,rows,env,s){
 const {sorted,flat:p,chunks}=canonicalInboxEncoding(rows,env.CGM_INBOX_CHUNKS==="1");
 const bytes=new TextEncoder().encode(p);
 if(bytes.length>500000)fail(503,"inbox_payload_limit");
 const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
 const id=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
 const [hit]=await run(d,st(d,"SELECT done,n FROM cgm_inbox WHERE id=?",id),s);
 if(hit&&hit.n===rows.length){s.receiptHits=rows.length;return inboxReply(s,hit.done===null?rows.length:0);}
 // Missing either known endpoint is proof this exact envelope is not fully materialized.
 // Only likely replays can require a full read of large batch contents.
 const head=sorted[0],tail=sorted.at(-1);
 let canScan=true;
 if(rows.length>200){
   const [ends]=await run(d,st(d,`SELECT
       EXISTS(SELECT 1 FROM cgm_observations WHERE date=? AND sgv=?) *
       EXISTS(SELECT 1 FROM cgm_observations WHERE date=? AND sgv=?) AS present`,
       head.date,head.sgv,tail.date,tail.sgv),s);
   canScan=ends.present===1;
   if(canScan){
     const day=Math.floor(Date.now()/86400000);
     const booked=await run(d,st(d,`UPDATE cgm_inbox_budget SET probe_day=?,probe_count=(CASE WHEN probe_day=? THEN probe_count ELSE 0 END)+1
         WHERE id=1 AND probe_day<=? AND (CASE WHEN probe_day=? THEN probe_count ELSE 0 END)<16 RETURNING id`,day,day,day,day),s);
     canScan=booked.length===1;
   }
 }
 if(canScan){
   const [known]=await run(d,st(d,"SELECT ("+exactSql+") AS n",p),s);
   if(known.n===rows.length){
     if(rows.length>200) await run(d,st(d,`INSERT INTO cgm_inbox(id,body,n,hi,off,done)
       SELECT ?,'[]',?,?,?,? WHERE (SELECT count(*) FROM cgm_inbox)<256 ON CONFLICT DO NOTHING`,
       id,rows.length,sorted[0].date,rows.length,Date.now()),s);
     s.verified=rows.length;return inboxReply(s,0);
   }
 }
 if(await tryDirect(d,rows,s))return inboxReply(s,0);
 if(!admitInbox(env))fail(503,"inbox_intake_paused");
 let body=p;
 if(chunks){
   // Flat and packed forms are ASCII integer JSON. Two brackets per chunk
   // plus the enclosing object's fixed bytes; don't re-encode a large body.
   const pre='{"v":2,"chunks":',post=']}' ;
   if(bytes.length+2*chunks.length+pre.length+1<=500000)
     body=pre+'['+chunks.join(',')+post;
 }
 const now=Date.now();
 const [r,k,h]=await batch(d,[
  st(d,`INSERT INTO cgm_inbox(id,body,n,hi) SELECT ?,?,?,?
   WHERE (SELECT count(*) FROM cgm_inbox WHERE done IS NULL)<32
   AND (SELECT count(*) FROM cgm_inbox)<256
   AND EXISTS(SELECT 1 FROM cgm_inbox_budget WHERE id=1 AND last_drain_tick BETWEEN ? AND ?) ON CONFLICT DO NOTHING`,id,body,rows.length,sorted[0].date,now-900000,now),
  st(d,"SELECT n,done FROM cgm_inbox WHERE id=?",id),
  st(d,"SELECT last_drain_tick BETWEEN ? AND ? AS ready FROM cgm_inbox_budget WHERE id=1",now-900000,now)
 ],s);
 if(k.results[0]?.n!==rows.length)fail(503,h.results[0]?.ready===1?"inbox_full":"inbox_schedule_unverified");
 if(!r.meta?.changes)s.receiptHits=rows.length;
 return inboxReply(s,k.results[0].done===null?rows.length:0);
}
function inboxReply(s,deferred){
 s.stage="complete";
 return reply({ok:true,version:VERSION,storage:"D1",archive:"asynchronous",historyPending:deferred>0,deferred,...s});
}
const packedRead="json_extract(body, '$.chunks[' || CAST((off/200) AS INTEGER) || ']')";
async function drainInbox(d,s,now=Date.now()){
 const day=Math.floor(now/86400000);
 const [qb,bb]=await batch(d,[
   st(d,`SELECT id,n,off,json_type(body) AS shape,
      CASE json_type(body) WHEN 'array' THEN body WHEN 'object' THEN ${packedRead} END AS payload,
      CASE WHEN json_type(body)='object' THEN json_extract(body,'$.v') END AS v,
      CASE WHEN json_type(body)='object' AND json_type(body,'$.chunks')='array' THEN json_array_length(body,'$.chunks') END AS blocks
      FROM cgm_inbox WHERE done IS NULL ORDER BY hi DESC,id LIMIT 1`),
   st(d,"SELECT drain_day,spent FROM cgm_inbox_budget WHERE id=1")],s);
 const q=qb.results[0], b=bb.results[0];
 if(!b)fail(503,"inbox_budget_missing");
 if(!q)return false;
 if(!Number.isSafeInteger(q.off)||!Number.isSafeInteger(q.n)||q.n<1||q.n>20000||
    q.off<0||q.off>=q.n||q.off%200!==0)fail(503,"inbox_bad_offset");
 const packed=q.shape==="object"&&q.v===2;
 if(!packed&&q.shape!=="array")fail(503,"inbox_unknown_format");
 if(packed&&q.blocks!==Math.ceil(q.n/200))fail(503,"inbox_count_mismatch");
 const a=JSON.parse(q.payload);
 if(!Array.isArray(a)||a.length!==(packed?Math.min(200,q.n-q.off):q.n))fail(503,"inbox_count_mismatch");
 const list=packed?a:a.slice(q.off,q.off+200), end=q.off+list.length, payload=JSON.stringify(list);
 if(!list.length||!list.every(r=>Array.isArray(r)&&r.length===2&&Number.isSafeInteger(r[0])&&Number.isSafeInteger(r[1])&&r[1]>=1&&r[1]<=1000))fail(503,"inbox_bad_slice");
 const cost=7*list.length+6;
 // This read is an early normal exit only. The subsequent batch still checks day, quota, and cursor atomically.
 if(b.drain_day>day||(b.drain_day===day&&b.spent+cost>30000))return false;
 const budget=st(d,`UPDATE cgm_inbox_budget SET drain_day=?,spent=(CASE WHEN drain_day=? THEN spent ELSE 0 END)+?
 WHERE id=1 AND drain_day<=? AND (CASE WHEN drain_day=? THEN spent ELSE 0 END)+?<=30000 RETURNING id`,day,day,cost,day,day,cost);
 const check=st(d,assertSql("EXISTS(SELECT 1 FROM cgm_inbox WHERE id=? AND off=? AND n=? AND done IS NULL AND "+
                (packed?"json_extract(body,'$.v')=2 AND "+packedRead+"=?":"json_type(body)='array' AND body=?")+
                ") AND EXISTS(SELECT 1 FROM cgm_inbox_budget WHERE id=1 AND drain_day<=? AND (CASE WHEN drain_day=? THEN spent ELSE 0 END)+?<=30000)"),
                q.id,q.off,q.n,packed?payload:q.payload,day,day,cost);
 await batch(d,[check,budget,st(d,INSERT_VALUES,payload),st(d,assertSql("("+exactSql+")=?"),payload,list.length),
  st(d,"UPDATE cgm_inbox SET off=?,done=?,body=CASE WHEN ? THEN '[]' ELSE body END WHERE id=? AND off=? AND done IS NULL",end,end===q.n?now:null,end===q.n?1:0,q.id,q.off)],s);
 return true;
}
async function pruneInbox(d,s,now=Date.now()){
 // Completed receipts are disposable metadata; the verified, permanent observation ledger remains.
 // Under metadata pressure keep at least 5 minutes of cheap retries, otherwise 48 hours.
 await run(d,st(d,`DELETE FROM cgm_inbox WHERE id IN
   (SELECT id FROM cgm_inbox INDEXED BY cgm_inbox_done WHERE done IS NOT NULL AND done<
     CASE WHEN EXISTS(SELECT 1 FROM cgm_inbox LIMIT 1 OFFSET 239) THEN ? ELSE ? END
   ORDER BY done,id LIMIT 8)`, now-300000,now-172800000),s);
}

return {
 async fetch(request,env){
  const s=stats();let response,error=null;
  try{response=await handle(request,env,s)}
  catch(e){error=e?.safe?e.message:s.stage+'_unexpected_error';response=reply({ok:false,version:VERSION,error,...s},e?.safe?e.status:502);}
  if(request.method==='POST'&&response.status!==401)console.log(JSON.stringify({version:VERSION,storage:'D1',status:response.status,...s,error}));
  return response;
 },
 async scheduled(controller,env){
  const s=stats('archive_start');
  try{
    if(readyInbox(env)&&env.CGM_INBOX_CRON==="1"&&controller.cron==="*/5 * * * *") {
      const now=Date.now(), millis=now%86400000,d=db(env);
      if(millis>=60000&&millis<86340000){ await drainInbox(d,s,now); await pruneInbox(d,s,now); }
      await run(d,st(d,'UPDATE cgm_inbox_budget SET last_drain_tick=? WHERE id=1 AND last_drain_tick<=?',now,now-60000),s);
      s.stage='inbox_tick';
    }
    // Archive and all external transports intentionally absent from QA.
  }
  catch(e){s.stage='archive_failed';s.error=e?.safe?e.message:'archive_unexpected_error';console.error(JSON.stringify({version:VERSION,...s}));throw new Error(s.error)}
  console.log(JSON.stringify({version:VERSION,...s}));
 }
};

})();
const cron = "*/5 * * * *", marker = 'CGM_SYNTHETIC_20261218';
function makeQa(candidate,fixture,authorization){
 return {
  async fetch() { return new Response(null,{status:404}); },
  async scheduled(controller, env){
   if(env.QA_ARMED!==marker||controller.cron!==cron||!env.CGM_DB)return;
   const slot=Math.floor(Number(controller.scheduledTime)/300000);
   if(!Number.isSafeInteger(slot)||slot<=0)return;
   const d=env.CGM_DB;
   const claim=await d.prepare("UPDATE cgm_synthetic_probe_guard SET state='running',slot=? WHERE id=1 AND marker=? AND state='ready' AND phase<4 AND slot<? RETURNING phase").bind(slot,marker,slot).first();
   if(!claim)return;
   const phase=claim.phase;
   const only={CGM_DB:d,CGM_UPLOAD_SECRET:'not-a-secret-synthetic-fixture-only',CGM_INBOX_SCHEMA:'1',CGM_INBOX_ADMISSION:'1',CGM_INBOX_CRON:'1',CGM_INBOX_CHUNKS:'1'};
   const finish=(state,next)=>d.prepare("UPDATE cgm_synthetic_probe_guard SET state=?,phase=? WHERE id=1 AND marker=? AND phase=? AND slot=? AND state='running'").bind(state,next,marker,phase,slot).run();
   console.log(JSON.stringify({qa:'CGM_SYNTHETIC',phase,signal:'begin'}));
   try {
    if(phase===0 || phase===3){
     await candidate.scheduled(controller,only);
     if(phase===3){
      const row=await d.prepare("SELECT count(*) AS n,MAX(off) AS progress FROM cgm_inbox WHERE n=20000").first();
      if(row.n!==1||row.progress!==200)throw Error('qa_drain_verification');
     }
    }else{
     const req=new Request('https://synthetic.invalid/api/v1/entries',{method:'POST',headers:{'content-type':'application/json','api-secret':authorization},body:phase===1?fixture.forward:fixture.reverse});
     const reply=await candidate.fetch(req,only);
     const b=await reply.json();
     if(reply.status!==200||b.received!==20000||
       (phase===1&&(b.deferred!==20000||b.d1RowsWritten>3))||
       (phase===2&&(b.receiptHits!==20000||b.d1RowsWritten!==0)))throw Error('qa_http_verification');
    }
    const next=phase+1;
    await finish(next===4?'done':'ready',next);
    console.log(JSON.stringify({qa:'CGM_SYNTHETIC',phase,signal:'pass'}));
   }catch(error){
    await finish('failed',phase);
    console.log(JSON.stringify({qa:'CGM_SYNTHETIC',phase,signal:'fail'}));
    throw new Error('qa_probe_failed');
   }
  }
 };
}

const qaFirst = Date.parse('2026-12-17T12:00:00Z')-20000;
const qaPoints=Array.from({length:20000},(_,i)=>({type:'sgv',date:qaFirst+i,sgv:1+i%1000}));
const qaFixture={forward:JSON.stringify(qaPoints),reverse:JSON.stringify(qaPoints.reverse())};
export default makeQa(qaCandidate,qaFixture,"e9a206e73dab8768157f9aa2cc2ea4b51c30d398");
