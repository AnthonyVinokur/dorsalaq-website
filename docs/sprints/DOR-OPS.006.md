# DOR-OPS.006 — One-command publication

Start on up-to-date main. Edit managed content using scripts/content-edit.mjs.
Run scripts/publish-content.ps1 -Message "Update content".
Use -DryRun for scope inspection or -ValidateOnly for local acceptance.
Configure NETLIFY_SITE_ID and NETLIFY_AUTH_TOKEN securely in the operator environment; never commit credentials.
Only content/site.json and generated index.html are allowed. Knowledge, images and other changes require separate review.
The script waits for the named CI workflow, merges by exact head SHA, waits for the Netlify published production commit and runs existing smoke tests.
Require protected main, current quality checks and no bypass in GitHub; configure Netlify production from main only.
On interruption after state creation, inspect audit/publication/publication-state.json, remain on recorded branch and use -Resume. Earlier failures require manual inspection. Never reset or force push to recover.
Acceptance pending: Windows PowerShell 5.1 execution, dry run, unauthorized change rejection, CI failure, deployment timeout, resume and real production publication. No automatic rollback. The smoke oracle does not test live AI inference. Concurrent publishers are not supported.
