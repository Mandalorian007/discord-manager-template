# Template reference

A template is a `.ts` file with a default export (wrap it in `defineTemplate` for autocomplete), or a `.json` file of the same shape. The schema lives in [`src/template/schema.ts`](../src/template/schema.ts) and is validated with zod before anything connects to Discord.

```ts
import { defineTemplate } from '../src/template/schema.js';
export default defineTemplate({ guild, everyone, roles, channels, categories });
```

## The two rules

1. **Omitted means untouched.** If you don't set `topic`, sync never touches a channel's topic. If you leave a role out of the template, sync never edits it. The one exception is `--prune`, which deletes unlisted roles and channels.
2. **Set means enforced.** If you set `permissions`, that becomes the exact permission list. If you set `overwrites`, that becomes the exact overwrite set, and anything else on that channel is removed.

## Top level

| Field | Type | Notes |
|---|---|---|
| `guild` | `{ name?: string }` | Server-level settings. Only `name` for now. |
| `everyone` | `{ permissions: Permission[] }` | Base permissions of `@everyone`. Exact list. |
| `roles` | `Role[]` | Top of the list = highest in Discord. |
| `channels` | `Channel[]` | Channels that aren't in a category (shown above all categories). |
| `categories` | `Category[]` | In display order, each with its channels. |

## Roles

```ts
{
  name: 'Moderator',
  id: '123…',              // optional: pin to a specific live role
  aliases: ['Mods'],       // optional: previous names, so the live role is renamed
  color: '#3498db',        // or a number: 0x3498db
  hoist: true,             // show separately in the member list
  mentionable: true,
  permissions: ['KickMembers', 'ManageMessages'],   // exact list; [] = none; omit = untouched
  members: ['123…', 'someusername'],                // exact member list; omit = untouched
}
```

- **Order is enforced** among the roles you manage. Unmanaged roles keep their slots, and managed roles are reordered among themselves.
- Bot and integration roles, and `@everyone`, are never managed as roles. Use `everyone` for `@everyone`.
- The bot can only edit, reorder or assign roles **below its own highest role**. Anything above shows up as a warning, not a failure.
- `members` is an exact list of user ids or usernames: sync adds the role to listed members and removes it from everyone else. If any entry doesn't resolve to a member, sync removes nobody (it only adds) and warns, so a typo can't strip the role from everyone. This needs the Server Members intent.

## Categories

```ts
{
  name: 'Staff',
  id: '…', aliases: ['Mod Area'],
  overwrites: [ { role: '@everyone', deny: ['ViewChannel'] }, { role: 'Moderator', allow: ['ViewChannel'] } ],
  channels: [ … ],
}
```

Categories keep their case (`Staff` stays `Staff`).

## Channels

```ts
{
  name: '💬︱general',
  type: 'text',          // text (default) | voice | announcement | forum | stage
  id: '…', aliases: ['general', 'chat'],
  topic: 'Talk about anything',
  nsfw: false,
  slowmode: 10,          // seconds, 0–21600
  bitrate: 64000,        // voice
  userLimit: 5,          // voice, 0–99
  overwrites: [ … ],     // see below
  messages: [ … ],       // see below
}
```

- **Text channel names are normalized by Discord**: lowercased, spaces become `-`. Sync applies the same rule, so `'General Chat'` is stored as `general-chat`. Voice, stage and category names keep their case and spaces.
- **Want a pretty separator?** Use `emoji︱name` with **U+FE31 `︱`** (presentation form for vertical em dash). It survives Discord's normalization; a plain `|` with spaces doesn't.
- **Type changes:** Discord can only convert text ↔ announcement (and announcement needs a Community server). Anything else is reported as a warning. Create the new channel and remove the old one yourself.
- Within a category, Discord always sorts text-like channels above voice-like ones, whatever order you write.

## Permission overwrites

```ts
overwrites: [
  { role: '@everyone', deny: ['SendMessages'] },
  { role: 'Moderator', allow: ['SendMessages', 'ManageMessages'] },
  { user: '123456789012345678', allow: ['ViewChannel'] },
]
```

- Each entry has exactly one of `role` (a role name, or `'@everyone'`) or `user` (a user id), plus `allow` and/or `deny`.
- A list you set is the **exact set**: any other overwrite on the channel is removed.
- **Inheritance:** a channel *without* `overwrites` copies its category's overwrites if the category defines them. If neither sets overwrites, the channel's permissions are left alone.
- A role referenced in an overwrite may be one the same sync creates. If a referenced role doesn't exist at apply time, sync refuses to write that channel rather than writing a smaller set. Dropping a deny you intended could expose a private channel.

Permission names are discord.js `PermissionFlagsBits` keys (`ViewChannel`, `SendMessages`, `ManageRoles`, …). Your editor autocompletes them.

A handy pattern for read-only channels:

```ts
const POSTING: Permission[] = ['SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'CreatePrivateThreads'];
overwrites: [{ role: '@everyone', deny: POSTING }]
```

## Bot-managed messages

```ts
messages: [
  { content: 'Plain text, up to 2000 chars' },
  {
    embeds: [{
      title: 'Rules', description: 'Markdown **works**', url: 'https://…', color: '#e67e22',
      fields: [{ name: '1. Be kind', value: '…', inline: false }],
      footer: 'small text at the bottom',
      image: 'assets/banner.png',   // repo-relative file, or an https URL
    }],
  },
]
```

- Messages are matched **by position** against the bot's own messages in that channel (oldest first, last 100 messages). Message 1 in the template is the bot's oldest message, and so on.
- Missing messages are posted. Changed ones are **edited in place**, so links and pins keep working. Extra bot messages are reported, and deleted only with `--prune --apply`.
- Other people's messages are never touched. A message needs `content` or at least one embed, and can have up to 10 embeds.
- Local images are uploaded as an attachment named `<file>-<hash8>.<ext>`. Because the hash is in the name, replacing the image file shows up as a diff.
- Messages are sent with mentions disabled, so `<@&roleId>` in a guide renders as a mention but never pings anyone.
- Keep long content in `templates/content.ts` and import it, as the example does.
- **Reordering** messages edits each one in place to its new content, so you don't need to delete anything. To start completely fresh, run `scripts/clear-bot-messages.ts` and sync again.

## Matching and renames

Sync has to decide which live object each template entry refers to. For roles, categories and channels:

1. **Pinned ids first.** Every entry with an `id` claims that object before anything else is matched.
2. Then each remaining entry tries, in order: exact `name` → `aliases` → the same names compared case- and separator-insensitively (`Mod Chat` ≈ `mod-chat` ≈ `mod_chat`).
3. Channels only match channels of a compatible kind (text-like vs voice-like). They look in their own category first, then server-wide, which is how a channel gets *moved* rather than duplicated.

A match through `id` or an alias, where the live name differs, **renames** the live object.

So, to rename `#lfg` to `#looking-for-group`:

```ts
{ name: 'looking-for-group', aliases: ['lfg'] }     // or: { name: 'looking-for-group', id: '…' }
```

If you just change `name`, sync can't find the old channel. It will create a new one and list the old one as unmanaged. The dry run makes this obvious; when you see `+ create` for something you meant to rename, add an alias.

`pnpm snapshot` writes `id` on everything, which is the most robust option for an established server. Hand-written templates for new servers usually don't need ids.

## Multiple templates

`pnpm sync path/to/other.ts` syncs any template file. Some uses:

- One template per server, plus `--guild` to pick the server.
- A small template that manages only one category on a server someone else mostly manages by hand. Omitted means untouched, so it's safe.
- `.json` templates generated by another tool.
