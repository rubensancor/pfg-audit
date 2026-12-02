## Agent skills

### Issue tracker

Issues live in GitHub Issues for `rubensancor/pfg-audit` (public), managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root, created only when needed. See `docs/agents/domain.md`.

## Releasing a version

Before the responsable tags `vX.Y.Z`, the agent sets `"version"` in `package.json` and writes the `## vX.Y.Z` section of `CHANGELOG.md` from what reached `main` since the last tag (`git log <last tag>..main`; merges and direct commits). The changelog is for docentes: Spanish, no jargon, what they will notice, in the vocabulary of `GLOSSARY.md`. The responsable reviews it, then pushes the tag; `.github/workflows/version.yml` refuses a tag without that section or with another version in `package.json`.
