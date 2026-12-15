# How sync works

Source: [`src/sync/`](../src/sync). About 1,000 lines. `plan.ts` holds the planners, `messages.ts` the message diffing, `resolve.ts` matching and permission helpers, and `run.ts` the executor.

## Plan, then apply

Each planner looks at the live server and the template and returns a list of **ops**:

```ts
interface Op {
  kind: 'create' | 'update' | 'reorder' | 'delete' | 'warn' | 'info';
  target: string;          // e.g. 'role "Moderator"', '#general in "Community"'
  changes: string[];       // human-readable diff lines
  run?: () => Promise<unknown>;   // only present for ops that change something
}
```

A dry run prints every op and calls nothing. An apply prints the same ops and then calls `run()` on each. The text you read in the dry run is produced by the same code that does the work, so the preview can't drift from what actually happens.

`warn` and `info` ops never have a `run`. They tell you about things sync won't or can't do: a role above the bot, a channel type Discord can't convert, unmanaged objects.

## Phases

Ops are planned and applied in phases, in this order:

| Phase | Does |
|---|---|
| `guild` | Server name |
| `roles` | Create/update roles and `@everyone` permissions |
| `roleOrder` | Reorder managed roles |
| `roleMembers` | Add/remove roles from members (only for roles with `members`) |
| `categories` | Create/update categories (name, overwrites) |
| `channels` | Create/update channels (name, parent, type, topic, slowmode, overwrites, …) |
| `channelOrder` | Reorder managed channels within each category |
| `messages` | Post/edit bot-managed messages |
| `prune` | List unmanaged roles/channels; delete them with `--prune --apply` |

During **apply**, sync re-fetches roles and channels from Discord before every phase and **re-plans** that phase. Later phases therefore see objects created earlier: a channel overwrite can reference a role that the `roles` phase just created, and a channel can be created inside a category from the `categories` phase.

A **dry run** plans every phase against the current state. If the template creates a role and also references it in an overwrite, the dry run notes `(role not created yet)` rather than failing.

## Safety rules

- **Dry run by default.** Nothing changes without `--apply`.
- **Stop on failure.** If any op in a phase fails, apply stops after that phase. Later phases don't run on top of a half-applied state. Fix the cause and run again; sync is idempotent, so finished work shows as no change.
- **One request per channel.** A channel's rename, move and new overwrites go to Discord in a single `edit()`. If you move a channel into a private category, there's no moment where it has moved but kept its old (public) permissions.
- **No reduced permission sets.** If an overwrite references a role that doesn't exist at apply time, the op fails instead of writing the overwrites it *could* resolve. A missing deny could make a private channel public.
- **No accidental member stripping.** If any entry in a role's `members` doesn't resolve, nobody is removed from that role.
- **Deletes need two flags.** Unmanaged roles, channels and extra bot messages are only ever *listed*, unless you pass `--prune --apply` together.
- **Webhooks survive.** Webhooks belong to a channel id; deleting the channel destroys them. Sync renames and moves channels in place and never prunes a channel that has webhooks. `scripts/delete-channel.ts` refuses those channels too.
- **No pings.** Bot-managed messages are sent with mentions disabled.
- **Audit log.** Role, channel and member changes carry the reason `discord-manager sync`, so you can find them under Server Settings → Audit Log.

## Ordering details

Discord stores positions per type, sorts text-like channels above voice-like ones within a category, and treats unmanaged channels as its own business. Sync reorders only the objects you manage, *within the slots they already occupy*. If an unmanaged channel sits third in a category, it stays third, and your managed channels are arranged around it.

Roles work the same way: managed roles are reordered among their own positions, so unmanaged roles keep their slots. Sync can't reorder roles at or above the bot's highest role.

## Matching

See [template-reference.md → Matching and renames](template-reference.md#matching-and-renames). In short: pinned `id`s claim their objects first, then the remaining entries match by exact name, then aliases, then a fuzzy name. Channels look in their own category first. A matched object whose name differs is renamed in place.

## Limits

These are intentionally out of scope (send a PR if you need them):

- Server settings beyond `name` (icon, verification level, system channel, …)
- Emojis, stickers, scheduled events, AutoMod rules, onboarding, forum tags, threads
- Role icons and gradient colours (only the primary colour is managed)
- Messages beyond the last 100 in a channel; components (buttons, selects)
- Slash commands. This is a configuration tool, not a long-running bot. It logs in, does its work and logs out.

## Extending it

To manage a new property, for example a channel's default auto-archive duration:

1. Add the field to the zod schema in `src/template/schema.ts`. It should be optional, so "omitted = untouched" holds.
2. In the relevant planner in `src/sync/plan.ts`, compare live vs. wanted, push a human-readable line into `changes`, and include the field in the create/edit payload.
3. Teach `src/cli/snapshot.ts` to export it, so snapshots round-trip.
4. Run `pnpm typecheck`, then `pnpm snapshot --out x.ts && pnpm sync x.ts` on a test server. It should report `0 change(s)`.

To manage a new kind of object, add a phase: append it to `PHASES` in `plan.ts`, write a `planX()` that returns `Op[]`, and wire it into `planPhase`. The executor, printing and dry run then work automatically.
