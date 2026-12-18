# GlucoPapa CGM: isolated staging test
Only synthetic fixtures; no production URL, cloud archive, field credentials or real observations. The upload/dedup/queue/drain functions used by the probe are retained. The public handler always responds 404; workers.dev, previews, routes and cron are off. Do not bind the production D1. No GitHub Actions workflows; disable Actions in the repo before uploading the code. Install Cloudflare's GitHub app for only this repo after owner approval. Cloudflare Workers Builds: source main, preview branches disabled, deploy command `npm run deploy:qa`, root directory ./, select no production worker. Confirm plan and quotas before deployment.
Local: npm ci; npm run build; node route-less-qa/guard-test.mjs; node route-less-qa/driver-integration.mjs.

Public source intentionally has no account identifier or usable database ID. Set
`QA_D1_DATABASE_ID` in the private Cloudflare build settings to the verified
isolated test database ID, never the production DB. `QA_CF_ACCOUNT_ID` is optional
if the build cannot infer the account. The generated deploy config is not
committed. Omit deployment entirely for local tests. Do not fork-connect this
repository to a live Worker.
