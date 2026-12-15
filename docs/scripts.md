# One-off scripts

`pnpm sync` handles **desired state**: what the server should look like. Some jobs are **actions** instead, like "kick these five people", "delete that channel" or "put 🔊 in front of every voice channel name". Those go in `scripts/` and use a small harness that is also dry-run first.

```sh
pnpm script scripts/<name>.ts                # dry run: prints what it would do
pnpm script scripts/<name>.ts --apply        # does it
pnpm script scripts/<name>.ts --guild <id>   # a different server than GUILD_ID
```

## Writing one

Copy [`scripts/example-prefix-voice-channels.ts`](../scripts/example-prefix-voice-channels.ts):

```ts
import { ChannelType } from 'discord.js';
import { runScript } from '../src/script.js';

await runScript(async ({ guild, act }) => {
  for (const c of guild.channels.cache.values()) {
    if (c.type !== ChannelType.GuildVoice || c.name.startsWith('🔊')) continue;
    await act(`rename "${c.name}" -> "🔊 ${c.name}"`, () => c.setName(`🔊 ${c.name}`));
  }
});
```

`runScript` logs in, fetches the server with its roles and channels already cached, runs your function and logs out. Your function receives:

| | |
|---|---|
| `guild` | The discord.js `Guild` |
| `client` | The logged-in `Client` |
| `apply` | `true` when `--apply` was passed |
| `act(description, fn)` | Prints `description`, and runs `fn` only with `--apply`. Errors are logged and counted instead of thrown, and the script exits non-zero if any happened |
| `log(...)` | `console.log` |

**Wrap every change in `act`.** That one rule is what makes the dry run trustworthy. Reads, such as fetching members, messages or webhooks, can happen directly.

For privileged data, pass intents: `runScript(fn, { intents: [GatewayIntentBits.GuildMembers] })`. To read flags, use `hasFlag('--x')` and `flagValue('--x')` from `src/client.ts`.

## Bundled scripts

**Read-only.** These never call `act`, so `--apply` does nothing:

| Script | Does |
|---|---|
| `overview.ts` | Server settings and features, and every member with their roles |
| `members.ts [--csv]` | Member list, sorted by join date |
| `webhooks.ts [--md]` | Webhooks and integrations per channel. Never prints tokens or URLs |
| `read-channel.ts <channelId> [--limit N] [--content]` | Print a channel's messages. `--content` needs the Message Content intent |
| `save-attachments.ts <channelId> <dir>` | Download a channel's attachments, e.g. into `assets/` so embeds can use them (Discord's CDN links expire) |

**Changes something.** These are dry runs unless you pass `--apply`:

| Script | Does |
|---|---|
| `kick.ts <user…> [--reason "…"]` | Kick members by id or username. Skips the owner and anyone above the bot |
| `delete-channel.ts <channelId…>` | Delete channels. Refuses channels with webhooks and categories that still have channels |
| `delete-emoji.ts <name\|id…>` | Delete custom emojis, e.g. so the next sync re-uploads a changed image (the emoji gets a new id) |
| `clear-bot-messages.ts <channelId>` | Delete the bot's own messages in a channel, so the next sync posts the template's messages fresh |
| `example-prefix-voice-channels.ts` | The example above |

When you only want one thing gone, use a targeted script like `delete-channel.ts` rather than `pnpm sync --prune --apply`.
