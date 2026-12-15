# discord-manager

Template-driven Discord server configuration with discord.js v14. `templates/server.ts` is the desired state. `pnpm sync` diffs it against the live server, and `--apply` makes the server match. The docs for people are `README.md` and `docs/`. This file holds the working rules for an AI agent operating the repo.

**Picking this up:** read `README.md`, then `docs/template-reference.md`, then run `pnpm sync` (a dry run). It should report `0 change(s)`. Anything else means either someone changed the server by hand or the template has edits that weren't applied. Ask the user which before acting.

## Commands

| Command | What it does |
|---|---|
| `pnpm sync [template]` | Dry-run diff of the live server against a template (default `templates/server.ts`) |
| `pnpm sync [template] --apply` | Apply that diff |
| `pnpm sync ... --only a,b` | Limit to some phases (see below) |
| `pnpm sync ... --prune` | Also list unmanaged roles, channels, emojis and extra bot messages (with `--apply`: delete them) |
| `pnpm snapshot [--out file.ts\|.json] [--no-ids]` | Export the live server as a template |
| `pnpm validate [template]` | Offline check: schema, duplicate names, embed image and emoji files, `systemChannel` |
| `pnpm script scripts/<name>.ts [--apply]` | Run a one-off script (dry run by default) |
| `pnpm invite` | Print the bot's add-to-server URL and the servers it's in |
| `pnpm typecheck` | `tsc` |

Every command that connects to Discord accepts `--guild <id>` to override `GUILD_ID`.

## Rules

- **No change to the live server without the user's explicit OK for that specific change.** Edit templates and dry-run freely, show the plan, and wait for "go". A direct request for one specific edit ("rename #general to #chat") counts as the OK for exactly that diff. Still dry-run first and confirm the diff matches the request.
- Never run `--prune --apply` without explicit confirmation. Prefer targeted scripts (`delete-channel.ts`, `delete-emoji.ts`, `clear-bot-messages.ts`).
- Before a big migration, take a backup: `pnpm snapshot --out snapshots/<date>-before.json` (gitignored).
- After an apply, run `pnpm sync` again, without `--only`, and confirm `0 change(s)`.
- Never read or print `.env`. Never print webhook URLs or tokens.
- After editing code or templates, run `pnpm typecheck` and `pnpm validate`. Commit after each completed change.
- Never delete or recreate a channel that has webhooks (`pnpm script scripts/webhooks.ts` lists them). Renaming it, moving it or changing its permissions is safe.
- Deleting an emoji (to change its image) gives it a new id, which breaks reactions and `<:name:id>` references. Confirm with the user first.

## Template model (`src/template/schema.ts`)

- Omitted = untouched. Set = enforced: `permissions`, `overwrites`, `members` and forum `tags` are exact sets.
- Matching (`plan.ts` `matchList`, `resolve.ts` `matchOne`, `emojis.ts` `matchEmojis`): entries with an `id` claim their objects first. The rest match by exact `name`, then `aliases`, then a name that ignores case and separators. Channels only match compatible kinds (text-like or voice-like), in their own category first, then server-wide. A match via id or alias renames the live object.
- **Renames:** change `name` *and* keep the old name in `aliases` (or pin the `id`). Otherwise sync creates a new object. A `+ create` in the dry run for something meant to be renamed is the tell.
- Array order is enforced (roles: top = highest). Unmanaged objects keep their slots.
- Role `members`: an exact list of ids or usernames. If any entry doesn't match a member, nobody is removed.
- A channel without `overwrites` inherits its category's overwrites if the category sets them. Otherwise its permissions are left alone. Overwrites that reference a missing role are refused at apply time.
- `guild: { name, systemChannel }`: `systemChannel` is the name of a text channel in the template. It's set in the `guildChannels` phase, after the channels exist.
- `emojis: [{ name, id?, aliases?, file? }]`: uploaded from repo files (max 256 KiB). A changed file only triggers a warning, never a re-upload, because Discord can't replace an emoji's image. If `emojis` is set, emojis not in the list show in prune. If it's omitted, emojis are ignored.
- Forum `tags`: an exact, ordered list of names or `{ name, emoji, moderated }`. Live tags are matched by name and keep their ids. A tag left out is deleted and drops off its posts.
- Channel `messages`: the bot's own non-system messages, matched by position (oldest first, last 100). Missing ones are posted, changed ones edited in place, extra ones reported (deleted only with `--prune`).
- Embed `image`: a repo-relative file (uploaded as `<stem>-<sha8>.<ext>`) or an https URL. Download images into `assets/`, because Discord CDN URLs expire.
- Text channel names get Discord's normalization (lowercase, spaces → `-`). For `emoji︱name`, use U+FE31 `︱`, not `|`.

## Sync engine (`src/sync/`)

- Phases, in order: guild, emojis, roles, roleOrder, roleMembers, categories, channels, channelOrder, guildChannels, messages, prune. `plan.ts` holds the planners and matching, `emojis.ts` the emoji phase, `messages.ts` the messages phase.
- `run.ts`: a dry run plans every phase against the current state. An apply re-fetches roles, channels and emojis and re-plans before each phase, and **stops after any phase with a failure**.
- A channel update is a single `edit()` (rename + move + overwrites). `--prune` never deletes a channel that has webhooks.
- Member fetches are rate-limited (about 1 per 30s); `fetchMembers` waits and retries. A ~30s pause during apply is normal.

## Scripts (`scripts/`)

Use `runScript` from `src/script.ts` and wrap every mutation in `act(description, fn)` so the dry run is honest. Start from `scripts/example-prefix-voice-channels.ts`. `docs/scripts.md` lists the bundled scripts.

## Discord gotchas

- Privileged intents (Developer Portal → Bot): **Server Members** is required, because sync always requests it. **Message Content** is only needed for `read-channel.ts --content`.
- The bot can only edit, reorder or assign roles below its own highest role.
- Discord can't convert channel types, except text ↔ announcement (Community servers only).
- Text-like channels always sort above voice-like ones within a category.
- Webhooks are bound to a channel id; deleting the channel destroys them.
- Emoji slots: 50 static and 50 animated, more with boosts.
