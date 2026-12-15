# Getting started

This takes about five minutes. Use a test server for your first run: create an empty one from the **+** button in Discord's server list.

## 1. Install

You need Node 22 or newer and pnpm (`npm i -g pnpm`, or `corepack enable`).

```sh
git clone https://github.com/Mandalorian007/discord-manager-template my-server
cd my-server
pnpm install
cp .env.example .env
```

## 2. Create the bot

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and click **New Application**. The name you choose is the bot's name.
2. Go to **Bot**.
   - Click **Reset Token**, copy the token and paste it into `.env` as `DISCORD_TOKEN`. Treat it like a password: anyone with it controls the bot. `.env` is gitignored.
   - Under **Privileged Gateway Intents**, turn on **Server Members Intent**. `pnpm sync` needs it to manage role membership, and the bot can't log in without it.
   - Optionally turn on **Message Content Intent**. Only `scripts/read-channel.ts --content` uses it.
   - Optionally turn off **Public Bot** so nobody else can add your bot to their server.

## 3. Find your server id

In Discord, open **User Settings → Advanced** and turn on **Developer Mode**. Then right-click your server's icon, choose **Copy Server ID**, and paste it into `.env` as `GUILD_ID`.

`.env` should now look like this:

```sh
DISCORD_TOKEN=MTIz...your-token...
GUILD_ID=123456789012345678
```

## 4. Invite the bot

```sh
pnpm invite
```

This prints an OAuth URL that requests the **Administrator** permission. Open it, pick your server, and authorize. Run `pnpm invite` again and the server should be listed under "In servers".

Then, in **Server Settings → Roles**, drag the bot's role **above every role you want it to manage**. Discord only lets a bot edit roles below its own highest role. Sync warns you when it can't.

> **Why Administrator?** Sync creates and edits roles, channels and permission overwrites, and posts in read-only channels. You can grant less (Manage Roles, Manage Channels, Send Messages, Embed Links, Attach Files, Read Message History, Manage Webhooks to read them, Kick Members for `kick.ts`). The bot can then only set permissions it has itself, and some ops will fail.

## 5. First sync

```sh
pnpm sync
```

This is a **dry run**: it connects, compares the server to `templates/server.ts`, and prints the plan without changing anything. On an empty server you'll see the example's roles, categories and channels as `+ create`, and Discord's default `#general` and `General` voice channel listed as unmanaged.

When the plan looks right:

```sh
pnpm sync --apply
pnpm sync           # run again: it should report 0 change(s)
```

If the second run shows changes, something didn't apply cleanly. Read the warnings; the usual cause is the bot's role sitting below a role it needs to edit.

## 6. Make it yours

There are two ways to start.

**From an existing server.** Snapshot it, so the template starts out matching the server exactly:

```sh
pnpm snapshot --out snapshots/before.json   # backup (snapshots/ is gitignored)
pnpm snapshot --out templates/server.ts     # becomes your template
pnpm sync                                   # 0 change(s)
```

The snapshot pins every role, category and channel by `id`, so later edits rename and move things in place. Then edit the file. Delete what you don't want to manage (deleting from the template never deletes from Discord), rename things, add overwrites. Run `pnpm sync` after each edit to see the effect.

**From scratch.** Edit `templates/server.ts` directly. The example covers most features. [template-reference.md](template-reference.md) covers the rest.

Either way, the loop is the same: **edit → `pnpm sync` → read the plan → `pnpm sync --apply` → `pnpm sync` shows 0 → commit.**

## Trying a template on another server

Every command accepts `--guild <id>`:

```sh
pnpm sync --guild 987654321098765432            # dry run against your test server
pnpm sync --guild 987654321098765432 --apply
```

The bot has to be in that server too. Note that `id`s pinned in a template belong to one server, so on a different server pinned entries fall back to name matching.

## Troubleshooting

| Symptom | Cause |
|---|---|
| `Used disallowed intents` | Turn on **Server Members Intent** in the Developer Portal (step 2). |
| `Bot is not in guild …` | Invite it with `pnpm invite`, or check `GUILD_ID`. |
| `bot role is not above this role` | Drag the bot's role higher in Server Settings → Roles. |
| `Missing Permissions` on apply | The bot lacks a permission it's trying to set or use. Administrator avoids this. |
| Sync wants to create a channel that already exists | The name doesn't match. Add the current name to `aliases`, or pin `id`. |
| `type is voice, template wants text` | Discord can't convert channel types. Create a new channel and remove the old one yourself. |
| A ~30 second pause during apply | Normal. Discord rate-limits full member fetches (only when a role has `members`). |
