import {readFileSync,writeFileSync} from "node:fs";
const conf = JSON.parse(readFileSync("wrangler.jsonc","utf8"));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nil = "00000000-0000-0000-0000-000000000000";
const id = process.env.QA_D1_DATABASE_ID;
const account = process.env.QA_CF_ACCOUNT_ID;
const db = conf.d1_databases?.[0];
if (conf.name !== "glucopapa-cgm-qa-synthetic-20261218" ||
    conf.main !== "route-less-qa/qa-worker.mjs" ||
    conf.workers_dev !== false || conf.preview_urls !== false ||
    !Array.isArray(conf.routes) || conf.routes.length !== 0 ||
    !Array.isArray(conf.triggers?.crons) || conf.triggers.crons.length !== 0 ||
    conf.d1_databases?.length !== 1 || db.database_name !== conf.name ||
    db.binding !== "CGM_DB" || db.database_id !== nil ||
    conf.account_id || conf.vars || conf.env) {
  throw new Error("Deploy refused: unexpected QA template");
}
if (!id || !uuid.test(id) || id === nil || (account && !/^[0-9a-f]{32}$/i.test(account))) {
  throw new Error("Deploy refused: set the verified test-only D1 ID in private Cloudflare build settings");
}
db.database_id=id;
if(account) conf.account_id=account;
writeFileSync("wrangler.qa.local.json",JSON.stringify(conf,null,2)+"\n",{mode:0o600});
