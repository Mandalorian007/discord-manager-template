import {
  ChannelType as DjsChannelType,
  type CategoryChannel,
  type Guild,
  type GuildChannelEditOptions,
  type GuildForumTagData,
  type Role,
} from 'discord.js';
import type { CategoryT, ChannelT, ForumTag, OverwriteT, RoleT, Template } from '../template/schema.js';
import {
  bits,
  CHANNEL_TYPE,
  diffOverwrites,
  diffPerms,
  effectiveChannelName,
  matchOne,
  resolveStrict,
  type Matchable,
  REASON,
  resolveOverwrites,
  sortGroup,
  templateChannelType,
  toOverwriteData,
  type ManagedChannel,
} from './resolve.js';
import { planMessages } from './messages.js';
import { planEmojis, pruneEmojis } from './emojis.js';

export type OpKind = 'create' | 'update' | 'reorder' | 'delete' | 'warn' | 'info';

export interface Op {
  kind: OpKind;
  target: string;
  changes: string[];
  run?: () => Promise<unknown>;
}

export const PHASES = ['guild', 'emojis', 'roles', 'roleOrder', 'roleMembers', 'categories', 'channels', 'channelOrder', 'guildChannels', 'messages', 'prune'] as const;
export type Phase = (typeof PHASES)[number];

export interface PlanOptions {
  prune: boolean;
}

// ---------- matching the whole template against the live guild ----------

interface DesiredChannel {
  def: ChannelT;
  parent: CategoryT | null;
}

export interface Matches {
  roles: Map<RoleT, Role | undefined>;
  categories: Map<CategoryT, CategoryChannel | undefined>;
  channels: Map<ChannelT, ManagedChannel | undefined>;
  desiredChannels: DesiredChannel[];
}

/**
 * Two passes: every entry pinned by `id` claims its object first, then the rest match by name.
 * (Single-pass would let an earlier unpinned entry steal a later pinned entry's object by name.)
 */
function matchList<D extends Matchable, L extends { id: string; name: string }>(
  defs: D[],
  all: L[],
  pools: (d: D) => L[][],
  used: Set<string>,
): Map<D, L | undefined> {
  const out = new Map<D, L | undefined>();
  for (const d of defs) {
    if (!d.id) continue;
    const hit = all.find((l) => l.id === d.id && !used.has(l.id));
    if (hit) {
      used.add(hit.id);
      out.set(d, hit);
    }
  }
  const result = new Map<D, L | undefined>();
  for (const d of defs) {
    let hit = out.get(d);
    if (!hit) {
      hit = matchOne({ ...d, id: undefined }, pools(d), used);
      if (hit) used.add(hit.id);
    }
    result.set(d, hit);
  }
  return result;
}

export function matchTemplate(guild: Guild, t: Template): Matches {
  const liveRoles = [...guild.roles.cache.values()]
    .filter((r) => !r.managed && r.id !== guild.id)
    .sort((a, b) => b.position - a.position);
  const roles = matchList(t.roles, liveRoles, () => [liveRoles], new Set());

  const liveChannels = [...guild.channels.cache.values()].filter((c): c is ManagedChannel => !c.isThread());
  const liveCats = liveChannels.filter((c): c is CategoryChannel => c.type === DjsChannelType.GuildCategory);
  const usedChannels = new Set<string>();
  const categories = matchList(t.categories, liveCats, () => [liveCats], usedChannels);

  const desiredChannels: DesiredChannel[] = [
    ...t.channels.map((def) => ({ def, parent: null })),
    ...t.categories.flatMap((cat) => cat.channels.map((def) => ({ def, parent: cat }))),
  ];
  const parentOf = new Map(desiredChannels.map((d) => [d.def, d.parent]));
  const nonCats = liveChannels.filter((c) => c.type !== DjsChannelType.GuildCategory);
  const channelDefs = desiredChannels.map((d) => ({
    ...d.def,
    // match on the Discord-normalized name first, then the raw template name
    name: effectiveChannelName(d.def.name, d.def.type),
    aliases: [d.def.name, ...(d.def.aliases ?? [])],
    __def: d.def,
  }));
  const matched = matchList(
    channelDefs,
    nonCats,
    (d) => {
      // only match channels of a compatible kind (text-like vs voice-like)
      const sameKind = nonCats.filter((c) => sortGroup(c.type) === sortGroup(CHANNEL_TYPE[d.type]));
      const parent = parentOf.get(d.__def);
      const parentId = parent ? (categories.get(parent)?.id ?? '__new__') : null;
      return [sameKind.filter((c) => c.parentId === parentId), sameKind];
    },
    usedChannels,
  );
  const channels = new Map<ChannelT, ManagedChannel | undefined>();
  for (const [d, live] of matched) channels.set(d.__def, live);

  return { roles, categories, channels, desiredChannels };
}

// ---------- phases ----------

function planGuild(guild: Guild, t: Template): Op[] {
  const want = t.guild;
  if (!want) return [];
  const changes: string[] = [];
  if (want.name !== undefined && guild.name !== want.name) changes.push(`name: ${JSON.stringify(guild.name)} -> ${JSON.stringify(want.name)}`);
  if (!changes.length) return [];
  return [{ kind: 'update', target: 'server', changes, run: () => guild.edit({ name: want.name, reason: REASON }) }];
}

/** Guild settings that point at channels. Runs after the channel phases so new channels exist. */
function planGuildChannels(guild: Guild, t: Template, m: Matches): Op[] {
  const want = t.guild?.systemChannel;
  if (want === undefined) return [];
  const d = m.desiredChannels.find((x) => x.def.name === want);
  if (!d) return [{ kind: 'warn', target: 'server', changes: [`systemChannel: no channel named ${JSON.stringify(want)} in the template`] }];
  const live = m.channels.get(d.def);
  if (!live) return [{ kind: 'info', target: 'server', changes: [`systemChannel -> #${want} after the channel is created`] }];
  if (guild.systemChannelId === live.id) return [];
  if (!live.isTextBased() || live.type !== DjsChannelType.GuildText) {
    return [{ kind: 'warn', target: 'server', changes: [`systemChannel: #${live.name} is not a text channel`] }];
  }
  const from = guild.systemChannel ? `#${guild.systemChannel.name}` : '(none)';
  return [{ kind: 'update', target: 'server', changes: [`systemChannel (join messages): ${from} -> #${live.name}`], run: () => guild.setSystemChannel(live.id, REASON) }];
}

export async function planPhase(phase: Phase, guild: Guild, t: Template, opts: PlanOptions): Promise<Op[]> {
  const m = matchTemplate(guild, t);
  switch (phase) {
    case 'guild':
      return planGuild(guild, t);
    case 'guildChannels':
      return planGuildChannels(guild, t, m);
    case 'emojis':
      return await planEmojis(guild, t);
    case 'roles':
      return planRoles(guild, t, m);
    case 'roleOrder':
      return planRoleOrder(guild, t, m);
    case 'roleMembers':
      return planRoleMembers(guild, m);
    case 'categories':
      return planCategories(guild, t, m);
    case 'channels':
      return planChannels(guild, m);
    case 'channelOrder':
      return planChannelOrder(guild, t, m);
    case 'messages':
      return planMessages(guild, m, opts);
    case 'prune':
      return [...(await planPrune(guild, m, opts)), ...pruneEmojis(guild, t, opts.prune)];
  }
}

const parseColor = (c: string | number | undefined) =>
  c === undefined ? undefined : typeof c === 'number' ? c : parseInt(c.replace('#', ''), 16);

function planRoles(guild: Guild, t: Template, m: Matches): Op[] {
  const ops: Op[] = [];

  if (t.everyone) {
    const ev = guild.roles.everyone;
    const changes = diffPerms('permissions', ev.permissions.bitfield, bits(t.everyone.permissions));
    if (changes.length)
      ops.push({
        kind: 'update',
        target: 'role @everyone',
        changes,
        run: () => ev.setPermissions(bits(t.everyone!.permissions), REASON),
      });
  }

  for (const [def, live] of m.roles) {
    const color = parseColor(def.color);
    if (!live) {
      ops.push({
        kind: 'create',
        target: `role "${def.name}"`,
        changes: [],
        run: () =>
          guild.roles.create({
            name: def.name,
            ...(color !== undefined && { colors: { primaryColor: color } }),
            ...(def.hoist !== undefined && { hoist: def.hoist }),
            ...(def.mentionable !== undefined && { mentionable: def.mentionable }),
            permissions: def.permissions ? bits(def.permissions) : 0n,
            reason: REASON,
          }),
      });
      continue;
    }
    const changes: string[] = [];
    if (live.name !== def.name) changes.push(`name: "${live.name}" -> "${def.name}"`);
    if (color !== undefined && live.colors.primaryColor !== color)
      changes.push(`color: #${live.colors.primaryColor.toString(16).padStart(6, '0')} -> #${color.toString(16).padStart(6, '0')}`);
    if (def.hoist !== undefined && live.hoist !== def.hoist) changes.push(`hoist: ${live.hoist} -> ${def.hoist}`);
    if (def.mentionable !== undefined && live.mentionable !== def.mentionable)
      changes.push(`mentionable: ${live.mentionable} -> ${def.mentionable}`);
    if (def.permissions) changes.push(...diffPerms('permissions', live.permissions.bitfield, bits(def.permissions)));
    if (!changes.length) continue;
    if (!live.editable) {
      ops.push({ kind: 'warn', target: `role "${live.name}"`, changes: ['bot role is not above this role; cannot edit', ...changes] });
      continue;
    }
    ops.push({
      kind: 'update',
      target: `role "${live.name}"`,
      changes,
      run: () =>
        live.edit({
          name: def.name,
          ...(color !== undefined && { colors: { primaryColor: color } }),
          ...(def.hoist !== undefined && { hoist: def.hoist }),
          ...(def.mentionable !== undefined && { mentionable: def.mentionable }),
          ...(def.permissions && { permissions: bits(def.permissions) }),
          reason: REASON,
        }),
    });
  }
  return ops;
}

function planRoleOrder(guild: Guild, t: Template, m: Matches): Op[] {
  const wanted = t.roles.map((d) => m.roles.get(d)).filter((r): r is Role => Boolean(r));
  if (wanted.length < 2) return [];
  const liveOrder = [...wanted].sort((a, b) => b.position - a.position);
  if (liveOrder.every((r, i) => r.id === wanted[i]!.id)) return [];

  const ops: Op[] = [];
  const blocked = wanted.filter((r) => !r.editable);
  if (blocked.length) {
    return [{ kind: 'warn', target: 'role order', changes: [`cannot reorder; bot is not above: ${blocked.map((r) => r.name).join(', ')}`] }];
  }
  // Reuse the slots the managed roles already occupy, so unmanaged roles keep their place.
  const slots = liveOrder.map((r) => r.position);
  const missing = t.roles.length - wanted.length;
  ops.push({
    kind: 'reorder',
    target: 'role order',
    changes: [
      `now: ${liveOrder.map((r) => r.name).join(' > ')}`,
      `want: ${wanted.map((r) => r.name).join(' > ')}`,
      ...(missing ? [`(${missing} new role(s) will be ordered on the next pass)`] : []),
    ],
    run: () => guild.roles.setPositions(wanted.map((role, i) => ({ role, position: slots[i]! }))),
  });
  return ops;
}

function planRoleMembers(guild: Guild, m: Matches): Op[] {
  const ops: Op[] = [];
  const all = [...guild.members.cache.values()];
  for (const [def, live] of m.roles) {
    if (!def.members) continue;
    const unresolved: string[] = [];
    const want = def.members
      .map((ref) => {
        const hit = all.find((mem) => mem.id === ref) ?? all.find((mem) => mem.user.username.toLowerCase() === ref.toLowerCase());
        if (!hit) unresolved.push(ref);
        return hit;
      })
      .filter((x) => x !== undefined);
    if (unresolved.length) ops.push({ kind: 'warn', target: `role "${def.name}" members`, changes: [`not in server: ${unresolved.join(', ')}`] });
    if (!live) {
      if (want.length) ops.push({ kind: 'info', target: `role "${def.name}" members`, changes: [`after creation: + ${want.map((x) => x.user.username).join(', ')}`] });
      continue;
    }
    const wantIds = new Set(want.map((x) => x.id));
    const add = want.filter((x) => !x.roles.cache.has(live.id));
    // if any ref didn't resolve, don't remove anyone (a typo shouldn't strip the role from a real member)
    const remove = unresolved.length ? [] : all.filter((x) => x.roles.cache.has(live.id) && !wantIds.has(x.id));
    if (!add.length && !remove.length) continue;
    const changes = [...add.map((x) => `+ ${x.user.username}`), ...remove.map((x) => `- ${x.user.username}`)];
    if (!live.editable) {
      ops.push({ kind: 'warn', target: `role "${live.name}" members`, changes: ['bot role is not above this role', ...changes] });
      continue;
    }
    ops.push({
      kind: 'update',
      target: `role "${live.name}" members`,
      changes,
      run: async () => {
        for (const x of add) await x.roles.add(live, REASON);
        for (const x of remove) await x.roles.remove(live, REASON);
      },
    });
  }
  return ops;
}

function planCategories(guild: Guild, _t: Template, m: Matches): Op[] {
  const ops: Op[] = [];
  for (const [def, live] of m.categories) {
    if (!live) {
      ops.push({
        kind: 'create',
        target: `category "${def.name}"`,
        changes: def.overwrites ? overwriteSummary(def.overwrites) : [],
        run: () =>
          guild.channels.create({
            name: def.name,
            type: DjsChannelType.GuildCategory,
            ...(def.overwrites && { permissionOverwrites: toOverwriteData(resolveStrict(guild, def.overwrites)) }),
            reason: REASON,
          }),
      });
      continue;
    }
    const changes: string[] = [];
    if (live.name !== def.name) changes.push(`name: "${live.name}" -> "${def.name}"`);
    const owDiff = def.overwrites ? diffOverwrites(guild, live.permissionOverwrites, def.overwrites) : [];
    changes.push(...owDiff);
    if (!changes.length) continue;
    ops.push({
      kind: 'update',
      target: `category "${live.name}"`,
      changes,
      run: () =>
        live.edit({
          ...(live.name !== def.name && { name: def.name }),
          ...(owDiff.length && { permissionOverwrites: toOverwriteData(resolveStrict(guild, def.overwrites!)) }),
          reason: REASON,
        }),
    });
  }
  return ops;
}

const overwriteSummary = (ows: OverwriteT[]) =>
  ows.map((o) => `overwrite ${o.role ?? `user:${o.user}`} allow[${o.allow.join(',')}] deny[${o.deny.join(',')}]`);

function planChannels(guild: Guild, m: Matches): Op[] {
  const ops: Op[] = [];
  for (const { def, parent } of m.desiredChannels) {
    const live = m.channels.get(def);
    const parentLive = parent ? m.categories.get(parent) : null;
    const where = parent ? ` in "${parent.name}"${parentLive ? '' : ' (new)'}` : '';
    const name = effectiveChannelName(def.name, def.type);
    const overwrites = def.overwrites ?? parent?.overwrites; // undefined = unmanaged

    if (!live) {
      ops.push({
        kind: 'create',
        target: `${def.type} #${name}${where}`,
        changes: def.tags && def.type === 'forum' ? [`tags: [${wantTags(def.tags, []).map(tagLabel).join(', ')}]`] : [],
        run: async () => {
          const parentId = parent ? m.categories.get(parent)?.id : undefined;
          if (parent && !parentId) throw new Error(`parent category "${parent.name}" does not exist`);
          await guild.channels.create({
            name,
            type: CHANNEL_TYPE[def.type] as DjsChannelType.GuildText,
            ...(parentId && { parent: parentId }),
            ...(def.topic !== undefined && { topic: def.topic }),
            ...(def.nsfw !== undefined && { nsfw: def.nsfw }),
            ...(def.slowmode !== undefined && { rateLimitPerUser: def.slowmode }),
            ...(def.bitrate !== undefined && { bitrate: def.bitrate }),
            ...(def.userLimit !== undefined && { userLimit: def.userLimit }),
            ...(def.tags && def.type === 'forum' && { availableTags: wantTags(def.tags, []) }),
            ...(overwrites && { permissionOverwrites: toOverwriteData(resolveStrict(guild, overwrites)) }),
            reason: REASON,
          });
        },
      });
      continue;
    }

    const changes: string[] = [];
    const edit: GuildChannelEditOptions = {};
    const liveType = templateChannelType(live.type);
    if (liveType !== def.type) {
      const convertible = new Set([liveType, def.type]).size === 2 && [liveType, def.type].every((x) => x === 'text' || x === 'announcement');
      if (convertible) {
        changes.push(`type: ${liveType} -> ${def.type}`);
        edit.type = CHANNEL_TYPE[def.type] as DjsChannelType.GuildText | DjsChannelType.GuildAnnouncement;
      } else {
        ops.push({ kind: 'warn', target: `#${live.name}`, changes: [`type is ${liveType ?? live.type}, template wants ${def.type}; Discord cannot convert. Delete/recreate manually.`] });
      }
    }
    if (live.name !== name) {
      changes.push(`name: "${live.name}" -> "${name}"`);
      edit.name = name;
    }
    const wantParent = parentLive?.id ?? null;
    if (parent && !parentLive) {
      changes.push(`move -> "${parent.name}" (new category)`);
    } else if (live.parentId !== wantParent) {
      changes.push(`move: ${live.parent?.name ?? '(top)'} -> ${parent?.name ?? '(top)'}`);
      edit.parent = wantParent;
      edit.lockPermissions = false;
    }
    const l = live as unknown as Record<string, unknown>;
    const prop = <K extends keyof GuildChannelEditOptions>(key: K, liveKey: string, want: GuildChannelEditOptions[K] | undefined) => {
      if (want === undefined || !(liveKey in l)) return;
      const cur = l[liveKey] ?? (key === 'topic' ? '' : l[liveKey]);
      const w = want ?? '';
      if (cur !== w) {
        changes.push(`${String(key)}: ${JSON.stringify(cur)} -> ${JSON.stringify(w)}`);
        edit[key] = want;
      }
    };
    prop('topic', 'topic', def.topic);
    prop('nsfw', 'nsfw', def.nsfw);
    prop('rateLimitPerUser', 'rateLimitPerUser', def.slowmode);
    prop('bitrate', 'bitrate', def.bitrate);
    prop('userLimit', 'userLimit', def.userLimit);
    if (def.tags) {
      if (live.type !== DjsChannelType.GuildForum) {
        ops.push({ kind: 'warn', target: `#${live.name}`, changes: ['tags are only supported on forum channels'] });
      } else {
        const cur = live.availableTags;
        const want = wantTags(def.tags, cur);
        if (tagsKey(cur) !== tagsKey(want)) {
          changes.push(`tags: [${cur.map(tagLabel).join(', ')}] -> [${want.map(tagLabel).join(', ')}]`);
          (edit as GuildChannelEditOptions & { availableTags?: GuildForumTagData[] }).availableTags = want;
        }
      }
    }

    const owDiff = overwrites ? diffOverwrites(guild, live.permissionOverwrites, overwrites) : [];
    changes.push(...owDiff);
    if (!changes.length) continue;

    ops.push({
      kind: 'update',
      target: `#${live.name}${where}`,
      changes,
      run: async () => {
        // parent may have been created during this apply
        if (parent && !parentLive) {
          const pid = m.categories.get(parent)?.id;
          if (!pid) throw new Error(`parent category "${parent.name}" does not exist`);
          Object.assign(edit, { parent: pid, lockPermissions: false });
        }
        // one request: move + rename + permissions, so a partial failure can't leave a channel exposed
        await live.edit({
          ...edit,
          ...(owDiff.length && { permissionOverwrites: toOverwriteData(resolveStrict(guild, overwrites!)) }),
          reason: REASON,
        });
      },
    });
  }
  return ops;
}

type TagLike = { id?: string; name: string; moderated?: boolean; emoji?: { id?: string | null; name?: string | null } | null };

/** Desired forum tags, reusing live tag ids (matched by name, case-insensitive). */
function wantTags(defs: ForumTag[], live: readonly TagLike[]): GuildForumTagData[] {
  return defs.map((d) => {
    const t = typeof d === 'string' ? { name: d } : d;
    const prev = live.find((x) => x.name.toLowerCase() === t.name.toLowerCase());
    return {
      ...(prev?.id && { id: prev.id }),
      name: t.name,
      moderated: t.moderated ?? false,
      emoji: t.emoji ? { id: null, name: t.emoji } : null,
    };
  });
}
const tagsKey = (tags: readonly TagLike[]) =>
  JSON.stringify(tags.map((t) => [t.name, !!t.moderated, t.emoji?.id ?? null, t.emoji?.name ?? null]));
const tagLabel = (t: TagLike) => `${t.emoji?.name ? t.emoji.name + ' ' : ''}${t.name}${t.moderated ? ' (mod)' : ''}`;

/**
 * Reorders managed channels within each container + sort group, keeping unmanaged
 * channels where they are (managed ones are shuffled among the slots they occupy).
 */
function planChannelOrder(guild: Guild, t: Template, m: Matches): Op[] {
  const ops: Op[] = [];
  const all = [...guild.channels.cache.values()].filter((c): c is ManagedChannel => !c.isThread());
  const visual = (a: ManagedChannel, b: ManagedChannel) => a.rawPosition - b.rawPosition || (BigInt(a.id) < BigInt(b.id) ? -1 : 1);

  const reorderGroup = (label: string, group: ManagedChannel[], desired: ManagedChannel[]) => {
    const current = [...group].sort(visual);
    const desiredIds = new Set(desired.map((c) => c.id));
    const managedNow = current.filter((c) => desiredIds.has(c.id));
    if (managedNow.length < 2 || managedNow.every((c, i) => c.id === desired[i]!.id)) return;
    let k = 0;
    const next = current.map((c) => (desiredIds.has(c.id) ? desired[k++]! : c));
    ops.push({
      kind: 'reorder',
      target: label,
      changes: [`now: ${managedNow.map((c) => c.name).join(', ')}`, `want: ${desired.map((c) => c.name).join(', ')}`],
      run: () => guild.channels.setPositions(next.map((channel, position) => ({ channel, position }))),
    });
  };

  // categories
  const cats = t.categories.map((d) => m.categories.get(d)).filter((c): c is CategoryChannel => Boolean(c));
  reorderGroup('category order', all.filter((c) => c.type === DjsChannelType.GuildCategory), cats);

  // channels inside each container, per sort group
  const containers: [string, string | null, ChannelT[]][] = [
    ['(top level)', null, t.channels],
    ...t.categories.flatMap((c): [string, string | null, ChannelT[]][] => {
      const live = m.categories.get(c);
      return live ? [[c.name, live.id, c.channels]] : [];
    }),
  ];
  for (const [label, parentId, defs] of containers) {
    const desired = defs
      .map((d) => m.channels.get(d))
      .filter((c): c is ManagedChannel => Boolean(c) && c!.parentId === parentId);
    const siblings = all.filter((c) => c.type !== DjsChannelType.GuildCategory && c.parentId === parentId);
    for (const g of ['text', 'voice'] as const) {
      reorderGroup(
        `order in ${label} (${g})`,
        siblings.filter((c) => sortGroup(c.type) === g),
        desired.filter((c) => sortGroup(c.type) === g),
      );
    }
  }
  return ops;
}

async function planPrune(guild: Guild, m: Matches, opts: PlanOptions): Promise<Op[]> {
  const ops: Op[] = [];
  const keepRoles = new Set([...m.roles.values()].filter(Boolean).map((r) => r!.id));
  const keepChannels = new Set(
    [...m.channels.values(), ...m.categories.values()].filter(Boolean).map((c) => c!.id),
  );
  const kind: OpKind = opts.prune ? 'delete' : 'info';
  const suffix = opts.prune ? '' : ' (unmanaged; --prune deletes)';

  const channels = [...guild.channels.cache.values()]
    .filter((c): c is ManagedChannel => !c.isThread() && !keepChannels.has(c.id))
    // delete children before their categories
    .sort((a, b) => Number(a.type === DjsChannelType.GuildCategory) - Number(b.type === DjsChannelType.GuildCategory));
  // Webhooks are bound to a channel id; deleting the channel destroys them. Never prune those.
  const hooked = new Set((await guild.fetchWebhooks()).map((h) => h.channelId));
  for (const c of channels) {
    if (hooked.has(c.id)) {
      ops.push({ kind: 'warn', target: `channel "${c.name}" has webhooks; never pruned (add it to the template)`, changes: [] });
      continue;
    }
    ops.push({ kind, target: `${c.type === DjsChannelType.GuildCategory ? 'category' : 'channel'} "${c.name}"${suffix}`, changes: [], ...(opts.prune && { run: () => c.delete(REASON) }) });
  }
  for (const r of guild.roles.cache.values()) {
    if (r.managed || r.id === guild.id || keepRoles.has(r.id)) continue;
    ops.push({
      kind: r.editable ? kind : 'info',
      target: `role "${r.name}"${r.editable ? suffix : ' (unmanaged, above bot)'}`,
      changes: [],
      ...(opts.prune && r.editable && { run: () => r.delete(REASON) }),
    });
  }
  return ops;
}
