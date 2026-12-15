# discord-manager

Template-driven Discord server configuration with discord.js v14. `templates/server.ts` is the desired state; `pnpm sync` diffs it against the live server and `--apply` makes the server match. Human docs are in `README.md` and `docs/`. This file holds the working rules for an AI agent operating the repo.

**Picking this up:** read `README.md`, then `docs/template-reference.md`. Run `pnpm sync` (dry run). It should report `0 change(s)`; anything else means someone changed the server by hand or the template has unapplied edits. Ask the user which one before acting.

## Commands

| Command | What it does |
|---|---|
| `pnpm sync [template]` | Dry-run diff of the live server vs a template (default `templates/server.ts`) |
| `pnpm sync [template] --apply` | Apply that diff |
| `pnpm sync ... --prune` | Also list unmanaged roles/channels/extra bot messages (with `--apply`: delete them) |
| `pnpm snapshot [--out file.ts\|.json] [--no-ids]` | Export the live server as a template |
| `pnpm validate [template]` | Check a template offline: schema, duplicate names, local images exist |
| `pnpm script scripts/<name>.ts [--apply]` | Run a one-off script (dry run by default) |
| `pnpm invite` | Print the bot's add-to-server URL and the servers it's in |
| `pnpm typecheck` | `tsc` |

All commands accept `--guild <id>` to override `GUILD_ID`.

## Rules

- **No change to the live server without the user's explicit OK for that specific change.** Edit templates and dry-run freely; show the plan; wait for "go". A direct request for a specific edit ("rename #general to #chat") counts as the OK for exactly that diff. Still dry-run first and confirm the diff matches the request.
- Never run `--prune --apply` without explicit confirmation. Prefer targeted scripts (`delete-channel.ts`, `clear-bot-messages.ts`).
- Before a big migration, take a backup: `pnpm snapshot --out snapshots/<date>-before.json` (gitignored).
- After an apply, run `pnpm sync` again and confirm `0 change(s)`.
- Never read or print `.env`. Never print webhook URLs or tokens.
- Run `pnpm typecheck` after editing code or templates. Commit after each completed change.
- Never delete or recreate a channel that has webhooks (`pnpm script scripts/webhooks.ts` lists them). Renaming, moving or re-permissioning it is safe.

## Template model (`src/template/schema.ts`)

- Omitted = untouched. Set = enforced (permissions and overwrite lists are exact sets).
- Matching (`src/sync/plan.ts` `matchList`, `src/sync/resolve.ts` `matchOne`): entries with `id` claim first; the rest match by exact `name`, then `aliases`, then a case/separator-insensitive name. Channels match compatible kinds (text-like vs voice-like), own category first, then server-wide. A match via id/alias renames the live object.
- **Renames:** change `name` *and* keep the old name in `aliases` (or pin `id`). Otherwise sync creates a new object. A `+ create` in the dry run for something meant to be renamed is the tell.
- Array order is enforced (roles: top = highest). Unmanaged objects keep their slots.
- Role `members`: exact list of ids/usernames. If any ref doesn't resolve, nobody is removed.
- A channel without `overwrites` inherits its category's overwrites if the category sets them, else is left alone. Overwrites referencing a missing role are refused at apply time.
- Channel `messages`: the bot's own messages, matched by position (oldest first, last 100). Missing → posted, changed → edited in place, extra → reported (deleted only with `--prune`).
- Embed `image`: repo-relative file (uploaded as `<stem>-<sha8>.<ext>`) or https URL. Download images into `assets/`; Discord CDN URLs expire.
- Text channel names get Discord's normalization (lowercase, spaces → `-`). For `emoji︱name` use U+FE31 `︱`, not `|`.

## Sync engine (`src/sync/`)

- `plan.ts` builds `Op`s per phase: guild, roles, roleOrder, roleMembers, categories, channels, channelOrder, messages, prune. `messages.ts` plans messages.
- `run.ts`: dry run plans all phases against current state. Apply re-fetches and re-plans before each phase, and **stops after any phase with a failure**.
- Channel updates are a single `edit()` (rename + move + overwrites). `--prune` never deletes a channel with webhooks.
- Member fetches are rate-limited (~1 per 30s); `fetchMembers` waits and retries. A ~30s pause during apply is normal.

## Scripts (`scripts/`)

Use `runScript` from `src/script.ts` and wrap every mutation in `act(description, fn)` so the dry run is honest. Start from `scripts/example-prefix-voice-channels.ts`. See `docs/scripts.md` for the bundled scripts.

## Discord gotchas

- Privileged intents (Developer Portal → Bot): **Server Members** is required (sync requests it); **Message Content** only for `read-channel.ts --content`.
- The bot can only edit, reorder or assign roles below its own highest role.
- Discord can't convert channel types, except text ↔ announcement (Community servers only).
- Text-like channels always sort above voice-like ones within a category.
- Webhooks are bound to a channel id; deleting the channel destroys them.
