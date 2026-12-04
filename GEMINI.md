# GEMINI.md · Buswatch (azure-local)

All project context, architecture rules, commands and working conventions are in AGENTS.md, imported here:

@AGENTS.md

If `AGENTS.local.md` exists (git-ignored, the owner's private working context), read it as well.

## Gemini CLI specifics

- Reply in Spanish; code, UI copy, commits and READMEs in English.
- One commit per change, no AI attribution trailers, never push.
- Don't start, stop or restart the owner's dev server, containers or Function Apps unless asked: editing `be-services/` already restarts the backend (watch mode) and stops local Function Apps.
