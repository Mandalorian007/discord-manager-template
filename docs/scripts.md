# One-off scripts

`pnpm sync` handles **desired state**: what the server should look like. Some jobs are **actions** instead: kick these five people, delete that channel, prefix every voice channel with 🔊. Those go in `scripts/`, using a harness that keeps the dry-run-first habit.

```sh
pnpm script scripts/<name>.ts            # dry run: prints what it would do
pnpm script scripts/<name>.ts --apply    # does it
pnpm script scripts/<name>.ts --guild <id>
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

`runScript` logs in, fetches the server (roles and channels are already cached), runs your function and logs out. The context gives you:

| | |
|---|---|
| `guild` | The discord.js `Guild` |
| `client` | The logged-in `Client` |
| `apply` | `true` with `--apply` |
| `act(description, fn)` | Prints `description`; runs `fn` only with `--apply`. Errors are logged and counted, not thrown, and the script exits non-zero if any failed |
| `log(...)` | `console.log` |

**Wrap every mutation in `act`.** That single rule makes the dry run trustworthy. Reads (fetching members, messages, webhooks) can happen directly.

If you need privileged data, pass intents: `runScript(fn, { intents: [GatewayIntentBits.GuildMembers] })`. Flags: `hasFlag('--x')` and `flagValue('--x')` from `src/client.ts`.

## Bundled scripts

Read-only (they never call `act`, so `--apply` does nothing):

| Script | Does |
|---|---|
| `overview.ts` | Server settings, features, and every member with their roles |
| `members.ts [--csv]` | Member list sorted by join date |
| `webhooks.ts [--md]` | Webhooks and integrations per channel. Never prints tokens or URLs |
| `read-channel.ts <channelId> [--limit N] [--content]` | Print a channel's messages. `--content` needs the Message Content intent |
| `save-attachments.ts <channelId> <dir>` | Download a channel's attachments locally (e.g. into `assets/` to reuse in embeds, since Discord CDN links expire) |

Mutating (dry run unless `--apply`):

| Script | Does |
|---|---|
| `kick.ts <user…> [--reason "…"]` | Kick members by id or username. Skips the owner and anyone above the bot |
| `delete-channel.ts <channelId…>` | Delete channels. Refuses channels with webhooks and non-empty categories |
| `clear-bot-messages.ts <channelId>` | Delete the bot's own messages in a channel, so the next sync reposts the template's messages fresh |
| `example-prefix-voice-channels.ts` | The example above |

Prefer targeted scripts like `delete-channel.ts` over `pnpm sync --prune --apply` when you only want one thing gone.
