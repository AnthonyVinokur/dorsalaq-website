# DOR-OPS.002–003 — Header refinement and controlled release

Schedule: December 4–5 and December 6–8, 2026. Base: 073039b.
One feature branch. No change to AI provider, quotas, knowledge or secrets.

## Pre-release gate
- Run existing Node tests and complete Python browser suite.
- Require zero failures; inspect desktop 1201/1440 and mobile 390 screenshots.
- Require injected wrapping, overlap and vertical displacement to be detected.
- Record commit SHA, test output and preview deploy ID. Verify preview navigation,
  keyboard access, short-screen scrolling, assistant round trip and no page errors.
- Confirm existing security headers and disabled/limited assistant behavior.
- Run one authorized live patent question; require 10,549,829 and no contradictory
  patent number. Record response, HTTP status and timestamp. This is a smoke test,
  not a general AI accuracy claim.
- Record current production deploy ID before merging; confirm Netlify production
  branch and rollback access. Merge only after pre-release gate passes.

## Production acceptance
- Verify Netlify deployed the merged commit, not merely a successful GitHub merge.
- Repeat browser navigation and visual inspection on https://dorsalaq.dev/.
- Repeat one bounded live patent question if quota permits; otherwise mark pending.
- Record deploy ID, commit, UTC timestamp, screenshots, observed results and operator.
- If any required check fails, stop acceptance and restore prior known-good Netlify
  deploy; verify restored homepage and record incident. Do not expose tokens.
- Status remains PENDING until all required observations are recorded.
