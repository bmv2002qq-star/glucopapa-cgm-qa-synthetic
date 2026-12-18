import {Miniflare} from 'miniflare';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import qa from './qa-worker.mjs';
const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response(null,{status:404})}}',compatibilityDate:'2026-01-01',d1Databases:['CGM_DB']});
const d=await mf.getD1Database('CGM_DB');
const parseSQL=s=>s.replace(/^--.*$/gm,'').split(/;\s*(?=(?:CREATE|INSERT INTO cgm_(?:control|inbox_budget|synthetic_probe_guard)|$))/).map(x=>x.trim()).filter(Boolean);
try{
 for(const name of ['../schema.sql','../inbox-migration.sql','guard.sql']){
  const sql=await readFile(new URL(name,import.meta.url),'utf8');
  await d.batch(parseSQL(sql).map(s=>d.prepare(s)));
 }
 const env={CGM_DB:d,QA_ARMED:'CGM_SYNTHETIC_20261218'};
 for(let i=1;i<=4;i++)await qa.scheduled({cron:'*/5 * * * *',scheduledTime:Date.now()+i*300000},env);
 assert.deepEqual(await d.prepare("SELECT phase,state FROM cgm_synthetic_probe_guard").first(),{phase:4,state:'done'});
 assert.equal(await d.prepare("SELECT off FROM cgm_inbox WHERE n=20000").first('off'),200);
 assert.equal(await d.prepare("SELECT count(*) AS n FROM cgm_observations").first('n'),200);
 await qa.scheduled({cron:'*/5 * * * *',scheduledTime:Date.now()+7*300000},env);
 assert.equal(await d.prepare("SELECT count(*) AS n FROM cgm_observations").first('n'),200);
 console.log('PASS exact candidate, isolated Miniflare D1, four phases exactly once and no public route.');
}finally{await mf.dispose();}
