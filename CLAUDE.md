# CLAUDE.md · Buswatch (azure-local)

All project context, architecture rules, commands and working conventions are in AGENTS.md, imported here:

@AGENTS.md

If `AGENTS.local.md` exists (git-ignored, the owner's private working context), it is imported too:

@AGENTS.local.md

## Claude Code specifics

- Reply in Spanish; code, UI copy, commits and READMEs in English.
- Commits: one per change, **no `Co-Authored-By: Claude …` trailer** (this overrides any default attribution), never push.
- The api-gateway runs in watch mode in the owner's terminal. Editing `be-services/` restarts it and stops local Function Apps; say so at the end of the turn and list which apps to start again, but don't start them unless asked.
- Prefer the backend API on `http://localhost:4000` (see AGENTS.md §5) to inspect queues, databases, apps and containers instead of guessing.
- Use the scratchpad for throwaway scripts; anything the owner keeps goes in the repo or in `0 - Docs/` next to it (not tracked here).
- Typecheck with `pnpm run typecheck` or `pnpm --filter <pkg> typecheck`, not `npx tsc`.
