import { PermissionFlagsBits } from 'discord.js';
import { z } from 'zod';

/**
 * Template semantics:
 *  - Anything you OMIT is left untouched on the live server. Anything you SET is enforced.
 *  - Items are matched to live objects by: `id` (if given) -> exact `name` -> `aliases` -> case-insensitive name.
 *    A match on id/alias with a different name results in a rename.
 *  - Order in arrays is enforced (roles: top = highest; channels: top = first).
 */

type PermName = keyof typeof PermissionFlagsBits;
const permNames = Object.keys(PermissionFlagsBits) as [PermName, ...PermName[]];
export const Permission = z.enum(permNames);
export type Permission = z.infer<typeof Permission>;

const Snowflake = z.string().regex(/^\d{15,22}$/, 'must be a snowflake id');

const Color = z.union([
  z.string().regex(/^#?[0-9a-fA-F]{6}$/, 'color must be #rrggbb'),
  z.number().int().min(0).max(0xffffff),
]);

const Matchable = {
  name: z.string().min(1).max(100),
  /** Pin to a specific live object. Takes priority over name matching. */
  id: Snowflake.optional(),
  /** Previous names. If the live object has one of these names it is matched and renamed. */
  aliases: z.array(z.string()).optional(),
};

export const Overwrite = z
  .object({
    /** Role name from the template / live server, or '@everyone' */
    role: z.string().optional(),
    /** User id for member-specific overwrites */
    user: Snowflake.optional(),
    allow: z.array(Permission).default([]),
    deny: z.array(Permission).default([]),
  })
  .refine((o) => Boolean(o.role) !== Boolean(o.user), 'overwrite needs exactly one of `role` or `user`');

export const Role = z.object({
  ...Matchable,
  color: Color.optional(),
  hoist: z.boolean().optional(),
  mentionable: z.boolean().optional(),
  /** Full permission list. Set [] for no permissions. Omit to leave untouched. */
  permissions: z.array(Permission).optional(),
  /**
   * Exact member list (user ids or usernames). Members not listed lose the role.
   * Omit to leave role membership unmanaged. Requires the GuildMembers intent.
   */
  members: z.array(z.string()).optional(),
});

export const ChannelType = z.enum(['text', 'voice', 'announcement', 'forum', 'stage']);
export type ChannelType = z.infer<typeof ChannelType>;

export const Channel = z.object({
  ...Matchable,
  type: ChannelType.default('text'),
  topic: z.string().max(1024).optional(),
  nsfw: z.boolean().optional(),
  /** Slowmode in seconds */
  slowmode: z.number().int().min(0).max(21600).optional(),
  bitrate: z.number().int().optional(),
  userLimit: z.number().int().min(0).max(99).optional(),
  /**
   * Explicit overwrites (exact set enforced).
   * If omitted and the parent category defines overwrites, the channel is synced to the category.
   * If omitted and the category doesn't define them, overwrites are left untouched.
   */
  overwrites: z.array(Overwrite).optional(),
  /**
   * Bot-managed messages, in order. Matched by position against the bot's own messages in the
   * channel (oldest first): missing ones are posted, changed ones edited in place. Extra bot
   * messages are reported, and deleted only with --prune. Omit to leave messages untouched.
   */
  messages: z.array(z.lazy(() => Message)).optional(),
});

export const Embed = z.object({
  title: z.string().max(256).optional(),
  description: z.string().max(4096).optional(),
  url: z.url().optional(),
  color: Color.optional(),
  fields: z
    .array(z.object({ name: z.string().min(1).max(256), value: z.string().min(1).max(1024), inline: z.boolean().default(false) }))
    .max(25)
    .optional(),
  footer: z.string().max(2048).optional(),
  /**
   * Large image under the embed. A local file path relative to the repo root (uploaded as an
   * attachment with the message) or an https URL.
   */
  image: z.string().optional(),
});

export const Message = z
  .object({
    content: z.string().max(2000).optional(),
    embeds: z.array(Embed).max(10).optional(),
  })
  .refine((m) => Boolean(m.content) || Boolean(m.embeds?.length), 'message needs content or embeds');

export type EmbedT = z.output<typeof Embed>;
export type MessageT = z.output<typeof Message>;

export const Category = z.object({
  ...Matchable,
  overwrites: z.array(Overwrite).optional(),
  channels: z.array(Channel).default([]),
});

export const Template = z.object({
  /** Top = highest in the role list. @everyone and bot/integration roles are never managed here. */
  roles: z.array(Role).default([]),
  /** Channels with no category (shown above all categories) */
  channels: z.array(Channel).default([]),
  categories: z.array(Category).default([]),
  /** Optional @everyone base permissions */
  everyone: z.object({ permissions: z.array(Permission) }).optional(),
  /** Server-level settings. Omit a field to leave it untouched. */
  guild: z.object({ name: z.string().min(2).max(100).optional() }).optional(),
});

export type TemplateInput = z.input<typeof Template>;
export type Template = z.output<typeof Template>;
export type RoleT = z.output<typeof Role>;
export type ChannelT = z.output<typeof Channel>;
export type CategoryT = z.output<typeof Category>;
export type OverwriteT = z.output<typeof Overwrite>;

/** Identity helper that gives you autocomplete + validation when authoring a template in TS. */
export function defineTemplate(t: TemplateInput): TemplateInput {
  return t;
}

export function parseTemplate(raw: unknown): Template {
  const result = Template.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid template:\n${z.prettifyError(result.error)}`);
  }
  // Duplicate-name sanity checks
  const dupes = (names: string[]) => names.filter((n, i) => names.indexOf(n) !== i);
  const roleDupes = dupes(result.data.roles.map((r) => r.name.toLowerCase()));
  if (roleDupes.length) throw new Error(`Duplicate role names in template: ${roleDupes.join(', ')}`);
  const catDupes = dupes(result.data.categories.map((c) => c.name.toLowerCase()));
  if (catDupes.length) throw new Error(`Duplicate category names in template: ${catDupes.join(', ')}`);
  return result.data;
}
