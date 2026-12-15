# Template reference

A template is a `.ts` file whose default export is the template object (wrap it in `defineTemplate` to get autocomplete), or a `.json` file of the same shape. The schema is in [`src/template/schema.ts`](../src/template/schema.ts). zod checks the template before anything connects to Discord, and `pnpm validate` runs the same check offline.

```ts
import { defineTemplate } from '../src/template/schema.js';
export default defineTemplate({ guild, everyone, emojis, roles, channels, categories });
```

- [The two rules](#the-two-rules)
- [Top level](#top-level)
- [Server](#server)
- [Roles](#roles)
- [Categories](#categories)
- [Channels](#channels) and [forum tags](#forum-tags)
- [Permission overwrites](#permission-overwrites)
- [Emojis](#emojis)
- [Bot-managed messages](#bot-managed-messages)
- [Matching and renames](#matching-and-renames)
- [Multiple templates](#multiple-templates)

## The two rules

1. **If you leave something out, sync leaves it alone.** Don't set `topic`, and sync never touches a channel's topic. Leave a role out of the template, and sync never edits it. The one exception is `--prune`: it deletes unlisted roles and channels, plus unlisted emojis if the template has an `emojis` list.
2. **If you set something, sync enforces it.** Set `permissions` and that becomes the role's exact permission list. Set `overwrites` and that becomes the channel's exact overwrite set, so any other overwrite on that channel is removed.

## Top level

| Field | Type | Notes |
|---|---|---|
| `guild` | `{ name?, systemChannel? }` | Server settings. See [Server](#server). |
| `everyone` | `{ permissions: Permission[] }` | Base permissions of `@everyone`, as an exact list. |
| `emojis` | `Emoji[]` | Custom emojis. Omit the field to leave emojis unmanaged. |
| `roles` | `Role[]` | The top of the list is the highest role in Discord. |
| `channels` | `Channel[]` | Channels outside any category. Discord shows them above all categories. |
| `categories` | `Category[]` | In display order, each with its channels. |

## Server

```ts
guild: {
  name: 'My Community',
  systemChannel: '👋︱welcome',   // must be the `name` of a text channel in this template
}
```

`systemChannel` is where Discord posts its own notices, such as "X joined the server". It's set in the `guildChannels` phase, after the channel phases, so it can point at a channel that the same sync creates.

## Roles

```ts
{
  name: 'Moderator',
  id: '123…',              // optional: pin to a specific live role
  aliases: ['Mods'],       // optional: previous names, so the live role is renamed instead of duplicated
  color: '#3498db',        // or a number: 0x3498db
  hoist: true,             // show separately in the member list
  mentionable: true,
  permissions: ['KickMembers', 'ManageMessages'],   // exact list; [] = none; omit = untouched
  members: ['123…', 'someusername'],                // exact member list; omit = untouched
}
```

- **Order is enforced** among the roles you manage. Unmanaged roles keep their slots, and managed roles are rearranged around them.
- Bot roles, integration roles and `@everyone` are never managed as roles. Use `everyone` for `@everyone`.
- The bot can only edit, reorder or assign roles that sit **below its own highest role**. For anything above, sync prints a warning; nothing fails.
- `members` is an exact list of user ids or usernames. Sync adds the role to the listed members and removes it from everyone else. If an entry doesn't match a member, sync warns and removes nobody, so a typo can't strip the role from everyone. This uses the Server Members intent.

## Categories

```ts
{
  name: 'Staff',
  id: '…', aliases: ['Mod Area'],
  overwrites: [ { role: '@everyone', deny: ['ViewChannel'] }, { role: 'Moderator', allow: ['ViewChannel'] } ],
  channels: [ … ],
}
```

Category names keep their case and spaces.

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
  tags: [ … ],           // forum only; see below
  messages: [ … ],       // see below
}
```

- **Discord normalizes text channel names.** It lowercases them and turns spaces into `-`, and sync applies the same rule, so `'General Chat'` becomes `general-chat`. Voice, stage and category names keep their case and spaces.
- **For a separator like `emoji︱name`, use U+FE31 `︱`** (the presentation form of a vertical em dash). It survives Discord's normalization. `emoji | name` with ASCII `|` turns into `emoji-|-name`.
- **Channel types can't change, with one exception.** Discord converts text ↔ announcement, and announcement channels need a Community server. For any other type change sync prints a warning, and you create the new channel and remove the old one yourself.
- Inside a category, Discord always lists text-like channels above voice-like ones, whatever order you write them in.

### Forum tags

```ts
{
  name: '📚︱resources', type: 'forum',
  tags: ['Guide', 'Question', { name: 'Official', emoji: '📌', moderated: true }],
}
```

- `tags` is the exact list of tags, in order, with at most 20. Each tag is either a name or `{ name, emoji?, moderated? }`. `emoji` is a unicode emoji, and `moderated: true` means only moderators can apply the tag.
- Existing tags are matched by name (ignoring case) and keep their id, so posts keep their tags when you rename a tag's case or change its emoji.
- **A tag you leave out is deleted, and it disappears from every post that had it.** Omit `tags` altogether to leave tags alone.

## Permission overwrites

```ts
overwrites: [
  { role: '@everyone', deny: ['SendMessages'] },
  { role: 'Moderator', allow: ['SendMessages', 'ManageMessages'] },
  { user: '123456789012345678', allow: ['ViewChannel'] },
]
```

- Each entry has exactly one of `role` (a role name or `'@everyone'`) or `user` (a user id), plus `allow` and/or `deny`.
- A list you set is the **exact set**: sync removes any other overwrite on the channel.
- **Inheritance.** A channel without `overwrites` gets its category's overwrites, if the category defines any. If neither sets overwrites, sync leaves the channel's permissions alone.
- An overwrite can name a role that the same sync creates. If the role still doesn't exist when it's time to write the overwrites, sync refuses to write that channel at all. Writing the smaller set could drop a deny and expose a private channel.

Permission names are the keys of discord.js `PermissionFlagsBits` (`ViewChannel`, `SendMessages`, `ManageRoles`, …), and your editor autocompletes them.

A handy pattern for read-only channels:

```ts
const POSTING: Permission[] = ['SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'CreatePrivateThreads'];
overwrites: [{ role: '@everyone', deny: POSTING }]
```

## Emojis

```ts
emojis: [
  { name: 'gg', file: 'assets/emojis/gg.png' },
  { name: 'pog', file: 'assets/emojis/pog.gif', aliases: ['poggers'] },   // renames an existing :poggers:
  { name: 'legacy', id: '123…' },                                          // pinned, image not managed
]
```

- `name`: 2–32 letters, digits or `_`. Use the emoji in Discord as `:name:`.
- `file`: a repo-relative PNG, GIF, JPG or WEBP, **256 KiB at most** (128×128 works well). Sync uploads it when the emoji doesn't exist yet.
- Existing emojis are matched by `id`, then name, then `aliases`. If the name differs, the emoji is renamed in place.
- **Discord can't replace an emoji's image.** When `file` no longer matches the live image, sync prints a warning and doesn't re-upload. To change the image, delete the emoji by hand and sync again. The emoji gets a new id, which breaks existing reactions and `<:name:id>` references.
- An emoji without `file` that isn't on the server produces a warning, because there's nothing to upload.
- If you set `emojis`, emojis not in the list show up as unmanaged, and `--prune --apply` deletes them. If you omit `emojis`, sync ignores emojis completely.
- To use a custom emoji inside a bot message, write `<:name:id>`, or `<a:name:id>` for an animated one. Copy the id after the first sync (in Discord, type `\:name:` and send it).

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

- **Matching is by position.** Sync compares the template's messages with the bot's own messages in the channel, oldest first, looking at the last 100 messages. Message 1 in the template is the bot's oldest message, and so on. Discord's system notices (like "bot joined") are ignored.
- **Missing messages are posted, and changed ones are edited in place,** so links and pins keep working. Sync reports extra bot messages and deletes them only with `--prune --apply`.
- **Other people's messages are never touched.** Each message needs `content` or at least one embed, and can have up to 10 embeds.
- **Local images are uploaded as attachments.** The attachment is named `<file>-<hash8>.<ext>`, so replacing the image file shows up as a diff.
- **Bot messages never ping anyone.** They're sent with mentions disabled: `<@&roleId>` still renders as a mention but doesn't notify. Link a channel with `<#channelId>`. A line starting with `-# ` renders as small grey text.
- Keep long content in `templates/content.ts` and import it, as the example does.
- **Reordering messages** edits each message in place to its new content. To start completely fresh, run `scripts/clear-bot-messages.ts` and then sync.

## Matching and renames

Sync has to work out which live object each template entry refers to. For roles, categories, channels and emojis:

1. **Pinned ids go first.** Every entry with an `id` claims that object before any other matching happens.
2. **Then names.** Each remaining entry tries its exact `name`, then its `aliases`, then the same names compared ignoring case and separators (`Mod Chat` ≈ `mod-chat` ≈ `mod_chat`).
3. **Channels only match their own kind,** text-like with text-like and voice-like with voice-like. They look in their own category first and then across the server, which is how a channel gets *moved* instead of duplicated.

If a match came through an `id` or an alias and the live name is different, sync **renames** the live object.

So to rename `#lfg` to `#looking-for-group`, write either of these:

```ts
{ name: 'looking-for-group', aliases: ['lfg'] }
{ name: 'looking-for-group', id: '…' }
```

If you change only `name`, sync can't find the old channel. It plans to create a new one and lists the old one as unmanaged. The dry run makes this obvious: if you see `+ create` for something you meant to rename, add an alias.

`pnpm snapshot` writes an `id` on everything, which is the safest choice for an established server. Hand-written templates for new servers usually don't need ids.

## Multiple templates

`pnpm sync path/to/other.ts` syncs any template file. Some uses:

- One template per server, with `--guild` to pick the server.
- A small template that manages a single category on a server people otherwise manage by hand. Everything you leave out is left alone, so that's safe.
- `.json` templates generated by another tool.
