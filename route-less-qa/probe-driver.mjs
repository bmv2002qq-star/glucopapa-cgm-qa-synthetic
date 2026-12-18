const cron = "*/5 * * * *", marker = 'CGM_SYNTHETIC_20261218';
export function makeQa(candidate,fixture,authorization){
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
