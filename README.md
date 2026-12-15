# discord-manager-template

[![CI](https://github.com/Mandalorian007/discord-manager-template/actions/workflows/ci.yml/badge.svg)](https://github.com/Mandalorian007/discord-manager-template/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Plan and apply for Discord servers.** Describe your server in a TypeScript file: roles, channels, permissions, custom emojis and the bot's own posts. `pnpm sync` shows exactly what would change on the live server, and `pnpm sync --apply` makes the change.

It works like `terraform plan` / `terraform apply`, for a Discord server, using [discord.js](https://discord.js.org) v14.

```text
$ pnpm sync
DRY RUN: templates/server.ts -> My Community (123456789012345678)

[emojis]
  + create  emoji :star:
      from assets/emojis/star.png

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

6 change(s), 0 warning(s). Re-run with --apply to execute.
```

## Why

Clicking through Discord's settings is fine for one channel. A restructure of a whole server goes wrong quickly: a channel ends up with the wrong permissions, a private category is visible to everyone for a few minutes, or someone edits the rules post by hand and nobody knows what changed. With this repo:

- **You see every change before it happens.** Every run is a dry run unless you pass `--apply`.
- **Your server lives in git.** Review changes in a pull request, roll back with `git revert`, and see who changed what.
- **Changes happen in place.** Existing channels are renamed and moved, never deleted and recreated, so history, pins and webhooks survive.
- **Only what you write is managed.** Leave something out and sync leaves it alone, so you can adopt this on a busy server one category at a time.
- **Bot posts are files, not clicks.** Welcome posts, rules and guides live in `templates/content.ts`. Change the text and the bot edits its existing message.
- **It's careful by default.** It stops after any failed phase, never writes a partial permission set, and never deletes anything unless you pass `--prune --apply`.

## What it manages

| Thing | What you can set |
|---|---|
| Server | name, system channel (where "X joined" messages appear) |
| `@everyone` | base permissions |
| Roles | name, colour, hoist, mentionable, permissions, order, exact member list |
| Categories | name, order, permission overwrites |
| Channels | text, voice, announcement, forum, stage: name, category, order, topic, NSFW, slowmode, bitrate, user limit, overwrites, forum tags |
| Custom emojis | upload from repo files, rename |
| Bot messages | plain text and embeds (title, description, fields, colour, footer, image), posted and then edited in place |

Anything else (AutoMod, onboarding, scheduled events and so on) is out of scope. You can still script it with the [one-off script harness](docs/scripts.md).

## Quick start

You need Node 22+ and [pnpm](https://pnpm.io). Use a throwaway test server the first time.

```sh
git clone https://github.com/Mandalorian007/discord-manager-template my-server
cd my-server
pnpm install
cp .env.example .env        # fill in DISCORD_TOKEN and GUILD_ID
pnpm invite                 # prints the URL that adds your bot to the server
pnpm sync                   # dry run against templates/server.ts
pnpm sync --apply           # apply it
pnpm sync                   # should now say: 0 change(s)
```

Creating the bot and finding the ids takes about five minutes. [Getting started](docs/getting-started.md) walks through it step by step.

**Already have a server?** Don't start from the example. Export what you have and edit that:

```sh
pnpm snapshot --out templates/server.ts
pnpm sync                   # 0 change(s): the template matches the server
```

## What a template looks like

```ts
import { defineTemplate } from '../src/template/schema.js';

export default defineTemplate({
  emojis: [{ name: 'gg', file: 'assets/emojis/gg.png' }],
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

`defineTemplate` gives you autocomplete and type checking in your editor, down to every permission name. The full example is [templates/server.ts](templates/server.ts). Every field is documented in the [template reference](docs/template-reference.md).

## Commands

| Command | What it does |
|---|---|
| `pnpm sync [template]` | Dry run: diff the live server against a template (default `templates/server.ts`) |
| `pnpm sync [template] --apply` | Apply that diff |
| `pnpm sync --only emojis,roles` | Limit the run to some [phases](docs/how-it-works.md#phases), e.g. to apply one part while another is still being reviewed |
| `pnpm sync --prune` | Also list unmanaged roles, channels, emojis and extra bot messages. With `--apply`, **deletes** them |
| `pnpm snapshot [--out file.ts\|file.json] [--no-ids]` | Export the live server as a template |
| `pnpm validate [template]` | Check a template offline: schema, duplicate names, image and emoji files |
| `pnpm script scripts/<name>.ts [--apply]` | Run a one-off script (dry run by default) |
| `pnpm invite` | Print the bot's add-to-server URL and the servers it's in |
| `pnpm typecheck` | Type-check templates, scripts and source |

Every command that talks to Discord takes `--guild <id>` to target a server other than `GUILD_ID`, which is handy for trying a template on a test server first.

## One-off scripts

Some jobs aren't a desired state. Kicking a list of users, deleting one channel and bulk renames are actions. For those, `scripts/` has a small script harness that also runs as a dry run by default:

```ts
import { runScript } from '../src/script.js';

await runScript(async ({ guild, act }) => {
  for (const c of guild.channels.cache.values())
    if (c.name.includes('old')) await act(`rename ${c.name}`, () => c.setName(c.name.replace('old', 'new')));
});
```

Without `--apply`, `act` only prints what it would do. The bundled scripts are listed in [docs/scripts.md](docs/scripts.md): server overview, member list, webhook inventory, read a channel, kick, delete a channel, and more.

## Docs

| | |
|---|---|
| [Getting started](docs/getting-started.md) | Create the bot, invite it, run your first sync, troubleshooting |
| [Template reference](docs/template-reference.md) | Every field; matching and renames; overwrites; emojis; messages |
| [How sync works](docs/how-it-works.md) | Phases, safety rules, limits, how to extend it |
| [Scripts](docs/scripts.md) | The one-off script harness and bundled scripts |
| [CLAUDE.md](CLAUDE.md) | Working rules for an AI coding agent (Claude Code or similar) running this repo for you |

## Project layout

```text
templates/        your server: server.ts (layout) and content.ts (bot messages)
assets/           images for embeds, and assets/emojis/ for custom emojis
scripts/          one-off scripts (dry run by default)
src/cli/          sync, snapshot, validate, invite entry points
src/sync/         planner and executor: plan.ts, emojis.ts, messages.ts, resolve.ts, run.ts
src/template/     the template schema (zod) and loader
docs/             documentation
```

## Making it yours

This is a GitHub template repo. Click **Use this template** (or clone it), then:

1. Replace `templates/server.ts` and `templates/content.ts` with your own, or start from `pnpm snapshot`.
2. Delete the example images in `assets/` that you don't use.
3. Write down what matters about *your* server in `docs/` or CLAUDE.md, such as what it's for, which channels have webhooks and who the staff are, so that you or an agent can pick it up later.

## License

[MIT](LICENSE)
