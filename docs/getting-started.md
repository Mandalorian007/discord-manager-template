# Getting started

This takes about five minutes. Use a test server for your first run. You can make an empty one with the **+** button in Discord's server list.

## 1. Install

You need Node 22 or newer and pnpm (`npm i -g pnpm`, or `corepack enable`).

```sh
git clone https://github.com/Mandalorian007/discord-manager-template my-server
cd my-server
pnpm install
cp .env.example .env
pnpm validate          # checks the example template offline; no bot needed yet
```

## 2. Create the bot

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and click **New Application**. The application's name becomes the bot's name.
2. Go to the **Bot** page.
   - Click **Reset Token**, copy the token, and paste it into `.env` as `DISCORD_TOKEN`. Treat it like a password, because anyone who has it controls the bot. `.env` is gitignored.
   - Under **Privileged Gateway Intents**, turn on **Server Members Intent**. Sync asks Discord for it on every run (it's how sync manages role membership), so without it the bot can't connect.
   - **Message Content Intent** is optional. Only `scripts/read-channel.ts --content` uses it.
   - Optionally turn off **Public Bot**, so nobody else can add your bot to their server.

## 3. Find your server id

In Discord, open **User Settings → Advanced** and turn on **Developer Mode**. Right-click your server's icon, choose **Copy Server ID**, and paste it into `.env` as `GUILD_ID`.

`.env` should now look like this:

```sh
DISCORD_TOKEN=MTIz...your-token...
GUILD_ID=123456789012345678
```

## 4. Invite the bot

```sh
pnpm invite
```

This prints an OAuth URL that asks for the **Administrator** permission. Open it, pick your server and click **Authorize**. When you run `pnpm invite` again, the server should appear under "In servers".

Next, open **Server Settings → Roles** and drag the bot's role **above every role you want it to manage**. Discord only lets a bot edit roles below its own highest role, and sync warns you about any role it can't touch.

> **Why Administrator?** Sync creates and edits roles, channels, permission overwrites and emojis, and it posts in read-only channels. You can grant less: Manage Roles, Manage Channels, Manage Guild, Manage Guild Expressions, Send Messages, Embed Links, Attach Files and Read Message History, plus Manage Webhooks for the webhook checks and Kick Members for `kick.ts`. Discord only lets a bot grant permissions it has itself, though, so with less than Administrator some changes will fail.

## 5. First sync

```sh
pnpm sync
```

This is a **dry run**. Sync connects, compares the server with `templates/server.ts`, and prints the plan without changing anything. On an empty server the plan shows the example's emojis, roles, categories and channels as `+ create`. Discord's default `#general` and `General` voice channel show up as unmanaged.

When the plan looks right, apply it and check:

```sh
pnpm sync --apply
pnpm sync           # run it again: it should report 0 change(s)
```

If the second run still shows changes, something didn't apply cleanly. Read the warnings. The usual cause is the bot's role sitting below a role it needs to edit.

## 6. Make it yours

You can start from your existing server or from scratch.

**From an existing server.** Take a snapshot, so the template starts out matching the server exactly:

```sh
pnpm snapshot --out snapshots/before.json   # a backup (snapshots/ is gitignored)
pnpm snapshot --out templates/server.ts     # your new template
pnpm sync                                   # 0 change(s)
```

The snapshot pins every role, category, channel and emoji by `id`, so later edits rename and move things in place. Then edit the file:

- Remove anything you don't want to manage. Removing it from the template never deletes it from Discord.
- Rename things, add overwrites, add bot messages.
- Snapshotted emojis have no `file`. To manage an emoji's image, save it into `assets/emojis/` and add `file`.

Run `pnpm sync` after each edit to see what it does.

**From scratch.** Edit `templates/server.ts` directly. The example covers most features, and the [template reference](template-reference.md) covers the rest.

Either way, the workflow is the same:

1. Edit the template.
2. Run `pnpm sync` and read the plan.
3. Run `pnpm sync --apply`.
4. Run `pnpm sync` again and check it shows 0 changes.
5. Commit.

## Trying a template on another server

Every command that talks to Discord accepts `--guild <id>`:

```sh
pnpm sync --guild 987654321098765432            # dry run against your test server
pnpm sync --guild 987654321098765432 --apply
```

The bot has to be in that server too. The `id`s pinned in a template belong to one server, so on any other server those entries fall back to matching by name.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Used disallowed intents` | Turn on **Server Members Intent** in the Developer Portal (step 2). |
| `Bot is not in guild …` | Invite it with `pnpm invite`, or check `GUILD_ID`. |
| `bot role is not above this role` | Drag the bot's role higher in Server Settings → Roles. |
| `Missing Permissions` on apply | The bot lacks a permission it's trying to use or grant. Give it Administrator. |
| Sync wants to create a channel that already exists | The name doesn't match. Add the current name to `aliases`, or pin the `id`. |
| `type is voice, template wants text` | Discord can't convert channel types. Create the new channel and remove the old one yourself. |
| `emoji :x: image differs from …` | Discord can't replace an emoji's image. See [Emojis](template-reference.md#emojis). |
| `Maximum number of emojis reached` | Servers get 50 static and 50 animated emoji slots, more with boosts. |
| A ~30 second pause during apply | Normal. Discord rate-limits full member fetches, which only happen when a role has `members`. |
