# DOR-OPS.007–008 — Website-wide content management

Planned cycles: December 5–6 and December 7–8, 2026. Shared branch: feature/dor-ops-007-008-website-wide-content.

All three committed HTML pages have managed static text bindings. The manifest includes original source spellings to preserve entities and whitespace. IDs are permanent; do not regenerate them. Sensitive entries include technical, legal, safety and functional literals. Dynamic JavaScript messages, SEO metadata and functional option values are outside ordinary editing; changing these still requires development. The initial classification is conservative and requires owner review.

## Operator

On clean, current main, list ordinary IDs:

```powershell
(Get-Content content/site.json -Raw -Encoding UTF8 | ConvertFrom-Json).pages | Where-Object classification -eq ordinary | Format-Table id,file,text
.\scripts\publish-content.ps1 -Id anatomy-title -Text 'Explore Dorsal AQ Anatomy' -DryRun
.\scripts\publish-content.ps1 -Id anatomy-title -Text 'Explore Dorsal AQ Anatomy'
```

Review the PR diff and type MERGE only when satisfied. Existing Netlify credentials and GitHub authentication are required. For manual manifest edits run `node scripts/content-gate.mjs --render content/site.json --all` before publication. Do not edit classification, original text metadata or bindings in ordinary publication. The existing recovery procedure remains applicable.

## Acceptance

Run `node scripts/content-gate.mjs --check content/site.json --all`, `node --test`, `python -m pytest tests/browser tests/operator -v`, and `git diff --check`. Production smoke checks all three pages and retains assistant route/security checks. Local Node tests passed; browser and Windows operator acceptance are outstanding. No live deployment was performed.
