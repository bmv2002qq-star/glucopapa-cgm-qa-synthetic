import {writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const base=Date.parse('2026-12-17T12:00:00Z');
const points=Array.from({length:20000},(_,i)=>({type:'sgv',date:base-20000+i,sgv:1+i%1000}));
const auth=createHash('sha1').update('not-a-secret-synthetic-fixture-only').digest('hex');
const body={forward:JSON.stringify(points),reverse:JSON.stringify([...points].reverse())};
await writeFile(new URL('generated-fixture.mjs',import.meta.url),'export const auth='+JSON.stringify(auth)+'; export default '+JSON.stringify(body)+';\n');
