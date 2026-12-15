# How sync works

The engine is in [`src/sync/`](../src/sync), about 1,100 lines:

| File | Role |
|---|---|
| `plan.ts` | Matches the template to the live server, and holds the planner for each phase |
| `emojis.ts` | Emoji matching, upload and image checks |
| `messages.ts` | Diffs and builds bot-managed messages |
| `resolve.ts` | Name matching, permission bitfields, overwrite diffs |
| `run.ts` | The executor: runs phases, prints, applies, stops on failure |

## Plan, then apply

Each planner looks at the live server and the template and returns a list of **ops**:

```ts
interface Op {
  kind: 'create' | 'update' | 'reorder' | 'delete' | 'warn' | 'info';
  target: string;                 // e.g. 'role "Moderator"', '#general in "Community"'
  changes: string[];              // human-readable diff lines
  run?: () => Promise<unknown>;   // only on ops that change something
}
```

A dry run prints every op and calls nothing. An apply prints the same ops and then calls each op's `run()`. The text in the dry run comes from the same ops that do the work, so the preview can't drift from what actually happens.

`warn` and `info` ops never have a `run`. They report things sync won't or can't do: a role above the bot, a channel type Discord can't convert, an emoji whose image changed, unmanaged objects.

## Phases

Ops are planned and applied in phases, in this order:

| Phase | Does |
|---|---|
| `guild` | Server name |
| `emojis` | Upload missing emojis, rename existing ones, check images |
| `roles` | Create and update roles; `@everyone` permissions |
| `roleOrder` | Reorder managed roles |
| `roleMembers` | Add the role to members and remove it (only for roles with `members`) |
| `categories` | Create and update categories (name, overwrites) |
| `channels` | Create and update channels (name, category, type, topic, slowmode, overwrites, forum tags, …) |
| `channelOrder` | Reorder managed channels within each category |
| `guildChannels` | Server settings that point at a channel (`systemChannel`), after the channels exist |
| `messages` | Post and edit bot-managed messages |
| `prune` | List unmanaged roles, channels and emojis; delete them with `--prune --apply` |

During **apply**, sync re-fetches roles, channels and emojis before every phase and **re-plans** that phase. That way each phase sees what earlier phases created. A channel overwrite can reference a role the `roles` phase just made, a channel can go into a category from the `categories` phase, and `systemChannel` can point at a brand-new channel.

A **dry run** plans every phase against the server as it is now. If the template both creates a role and uses it in an overwrite, the dry run notes `(role not created yet)` instead of failing.

### Running some phases only

```sh
pnpm sync --only emojis                    # dry run of just the emoji phase
pnpm sync --only roles,roleOrder --apply   # apply only role changes
```

This is useful when one part of a diff is ready and another is still under review. Phase names are the ones in the table above, and an unknown name is an error. Phases you leave out are neither planned nor printed, so the final `0 change(s)` check needs a run without `--only`.

## Safety rules

- **Dry run by default.** Nothing changes without `--apply`.
- **Stop on failure.** If any op in a phase fails, apply stops after that phase, so later phases never run on top of a half-applied state. Fix the cause and run again. Sync is idempotent: work that already finished shows as no change.
- **One request per channel.** A channel's rename, move and new overwrites go to Discord in a single `edit()`. When you move a channel into a private category, it never sits there for a moment with its old, public permissions.
- **No partial permission sets.** If an overwrite names a role that doesn't exist at apply time, the op fails instead of writing only the overwrites it *could* resolve. A missing deny could make a private channel public.
- **No accidental member stripping.** If any entry in a role's `members` doesn't match a member, nobody loses that role.
- **Emojis are never re-uploaded.** Discord can't replace an emoji's image. Deleting and recreating it would change its id and remove its reactions, so a changed file only produces a warning.
- **Deleting takes two flags.** Unmanaged roles, channels, emojis and extra bot messages are only *listed* unless you pass `--prune` and `--apply` together.
- **Webhooks survive.** A webhook belongs to its channel's id, and deleting the channel destroys it. Sync renames and moves channels in place and never prunes a channel that has webhooks. `scripts/delete-channel.ts` refuses those channels too.
- **No pings.** Bot-managed messages are sent with mentions disabled.
- **Audit log.** Server, role, channel, emoji and member changes carry the reason `discord-manager sync`, so you can find them in Server Settings → Audit Log.

## Ordering details

Discord stores positions per channel type and always sorts text-like channels above voice-like ones in a category. Sync reorders only the objects you manage, *within the slots they already occupy*. If an unmanaged channel sits third in a category, it stays third, and your managed channels are arranged around it.

Roles work the same way: managed roles are reordered among their own positions, so unmanaged roles keep their slots. Sync can't move roles at or above the bot's highest role.

## Matching

See [Matching and renames](template-reference.md#matching-and-renames) in the template reference. In short, pinned `id`s claim their objects first. The remaining entries match by exact name, then aliases, then a name that ignores case and separators. Channels look in their own category first. A matched object with a different name is renamed in place.

## Limits

These are out of scope for now. Pull requests are welcome.

- Server settings other than `name` and `systemChannel`, such as icon, verification level and rules channel
- Stickers, soundboard sounds, scheduled events, AutoMod rules, onboarding, threads
- Role icons and gradient colours (only the primary colour is managed)
- Messages older than the last 100 in a channel, and message components (buttons, selects)
- Slash commands. This is a configuration tool, not a bot that stays online: it logs in, does its work and logs out.

## Extending it

To manage a new property, for example a channel's default auto-archive duration:

1. Add the field to the zod schema in `src/template/schema.ts`. Make it optional, so that leaving it out still means "untouched".
2. In the matching planner in `src/sync/plan.ts`, compare the live and wanted values, push a readable line into `changes`, and include the field in the create or edit payload.
3. Teach `src/cli/snapshot.ts` to export it, so a fresh snapshot shows 0 changes.
4. Run `pnpm typecheck`. Then, on a test server, run `pnpm snapshot --out x.ts && pnpm sync x.ts`. It should report `0 change(s)`.

To manage a new kind of object, add a phase. `src/sync/emojis.ts` is a compact example:

1. Add the phase name to `PHASES` in `plan.ts`. Its position sets when it runs.
2. Write a `planX(guild, template)` that returns `Op[]`, and add it to the `switch` in `planPhase`.
3. If the objects can be unmanaged, add them to the `prune` phase.
4. If the phase needs fresh data, re-fetch it in `run.ts`.

Printing, dry run, `--only` and stop-on-failure then work with no further changes.
