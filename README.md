# discord-manager-template

**Plan and apply for Discord servers.** You describe roles, channels, categories, permission overwrites and bot-posted messages in a TypeScript file. `pnpm sync` shows exactly what would change on the live server, and `pnpm sync --apply` makes the change.

It works like `terraform plan` / `terraform apply`, for a Discord server, using [discord.js](https://discord.js.org) v14.

```text
$ pnpm sync
DRY RUN: templates/server.ts -> My Community (123456789012345678)

[roles]
  + create  role "Moderator"
  ~ update  role "Member"
      color: #99aab5 -> #2ecc71

[channels]
  ~ update  #general in "Community"
      name: "general" -> "💬︱general"
  + create  text #📋︱mod-log in "Staff"
  ~ update  #announcements in "Info"
      overwrite Moderator allow: +SendMessages

[messages]
  ~ update  message 1 in #📜︱rules
      embed[0].fields: changed

5 change(s), 0 warning(s). Re-run with --apply to execute.
```

## Why

Clicking through Discord's settings is fine for one channel. When you restructure a whole server it goes wrong quickly: a channel gets the wrong permissions, a private category is visible to everyone for a few minutes, a rules post gets edited by hand and nobody knows what changed. With this repo:

- **You see the change before it happens.** Every run is a dry run unless you pass `--apply`.
- **The server is defined in git.** Review changes in a PR, roll back with `git revert`, and keep a history of who changed what.
- **Edits happen in place.** Existing channels are renamed and moved, never deleted and recreated, so message history, pins and webhooks survive.
- **Only what you write is managed.** Leave something out of the template and sync leaves it alone. You can adopt this on a busy server one category at a time.
- **Bot messages are content, not clicks.** Welcome posts, rules and guides live in `templates/content.ts`. Change the text, and the bot edits its existing message in place.
- **It's careful by default.** It stops after any failed phase, writes a channel's rename, move and permissions in one request, refuses to write a permission set that references a missing role, and never deletes anything unless you ask with `--prune --apply`.

## Quick start

You need Node 22+ and [pnpm](https://pnpm.io). Use a throwaway test server the first time.

```sh
git clone https://github.com/Mandalorian007/discord-manager-template my-server
cd my-server
pnpm install
cp .env.example .env        # fill in DISCORD_TOKEN and GUILD_ID
pnpm invite                 # prints the URL to add your bot to the server
pnpm sync                   # dry run against templates/server.ts
pnpm sync --apply           # make it so
pnpm sync                   # should now say: 0 change(s)
```

Creating the bot and finding the ids takes about five minutes. [docs/getting-started.md](docs/getting-started.md) walks through it step by step.

**Already have a server?** Don't start from the example. Export what you have and edit from there:

```sh
pnpm snapshot --out templates/server.ts
pnpm sync                   # 0 change(s): the template matches the server
```

## What a template looks like

```ts
import { defineTemplate } from '../src/template/schema.js';

export default defineTemplate({
  roles: [
    { name: 'Moderator', color: '#3498db', hoist: true, permissions: ['KickMembers', 'ManageMessages'] },
    { name: 'Member', color: '#2ecc71' },
  ],
  categories: [
    {
      name: 'Info',
      overwrites: [{ role: '@everyone', deny: ['SendMessages'] }], // read-only for everyone
      channels: [
        { name: '📜︱rules', messages: [{ embeds: [{ title: 'Rules', description: 'Be kind.' }] }] },
        { name: '📢︱announcements' },
      ],
    },
    {
      name: 'Staff',
      overwrites: [
        { role: '@everyone', deny: ['ViewChannel'] },
        { role: 'Moderator', allow: ['ViewChannel'] },
      ],
      channels: [{ name: 'mod-chat' }, { name: 'Staff Voice', type: 'voice' }],
    },
  ],
});
```

`defineTemplate` gives you autocomplete and type checking in your editor, including every permission name. The full example is in [templates/server.ts](templates/server.ts), and every field is documented in [docs/template-reference.md](docs/template-reference.md).

## Commands

| Command | What it does |
|---|---|
| `pnpm sync [template]` | Dry run: diff the live server against a template (default `templates/server.ts`) |
| `pnpm sync [template] --apply` | Apply that diff |
| `pnpm sync --prune` | Also list unmanaged roles, channels and extra bot messages. With `--apply`, **deletes** them |
| `pnpm snapshot [--out file.ts\|file.json] [--no-ids]` | Export the live server as a template |
| `pnpm validate [template]` | Check a template offline: schema, duplicate names, local images exist |
| `pnpm script scripts/<name>.ts [--apply]` | Run a one-off script (dry run by default) |
| `pnpm invite` | Print the bot's add-to-server URL and the servers it's in |
| `pnpm typecheck` | Type-check templates, scripts and source |

Every command takes `--guild <id>` to target a different server than `GUILD_ID`. That's useful for trying a template on a test server first.

## One-off scripts

Some changes aren't "desired state": kicking a list of users, deleting a channel by id, a bulk rename. For those, `scripts/` has a small harness with the same dry-run-first behaviour:

```ts
import { runScript } from '../src/script.js';

await runScript(async ({ guild, act }) => {
  for (const c of guild.channels.cache.values())
    if (c.name.includes('old')) await act(`rename ${c.name}`, () => c.setName(c.name.replace('old', 'new')));
});
```

Without `--apply`, `act` only prints. The bundled scripts (overview, member list, webhook inventory, read a channel, kick, delete channel, and more) are listed in [docs/scripts.md](docs/scripts.md).

## Docs

- [Getting started](docs/getting-started.md): create the bot, invite it, first sync
- [Template reference](docs/template-reference.md): every field, matching and renames, overwrites, messages
- [How sync works](docs/how-it-works.md): phases, safety rules, limits
- [Scripts](docs/scripts.md): the one-off script harness and bundled scripts
- [CLAUDE.md](CLAUDE.md): working rules for AI coding agents (Claude Code and similar) that run this repo for you

## Project layout

```text
templates/        your server: server.ts (layout) and content.ts (bot messages)
assets/           images referenced by embeds
scripts/          one-off scripts (dry run by default)
src/cli/          sync, snapshot, invite entry points
src/sync/         planner and executor (plan.ts, messages.ts, resolve.ts, run.ts)
src/template/     the template schema (zod) and loader
docs/             documentation
```

## Using it for your own server

This is a GitHub template repo: click **Use this template** (or clone it), then:

1. Replace `templates/server.ts` and `templates/content.ts` with your own (or `pnpm snapshot`).
2. Delete `assets/example-banner.png` if you don't use it.
3. Keep notes about *your* server (what it's for, which channels have webhooks, who's staff) in `docs/` or in CLAUDE.md, so you or an agent can pick it up later.

## License

[MIT](LICENSE)
