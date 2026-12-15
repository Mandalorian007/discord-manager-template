import {
  ChannelType as DjsChannelType,
  OverwriteType,
  PermissionsBitField,
  type Guild,
  type NonThreadGuildBasedChannel,
  type PermissionOverwriteManager,
  type Role,
} from 'discord.js';
import type { ChannelType, OverwriteT, Permission } from '../template/schema.js';

export const REASON = 'discord-manager sync';

// ---------- channel types ----------

export const CHANNEL_TYPE: Record<ChannelType, DjsChannelType> = {
  text: DjsChannelType.GuildText,
  voice: DjsChannelType.GuildVoice,
  announcement: DjsChannelType.GuildAnnouncement,
  forum: DjsChannelType.GuildForum,
  stage: DjsChannelType.GuildStageVoice,
};

export function templateChannelType(t: DjsChannelType): ChannelType | undefined {
  return (Object.entries(CHANNEL_TYPE) as [ChannelType, DjsChannelType][]).find(([, v]) => v === t)?.[0];
}

const TEXT_LIKE = new Set<DjsChannelType>([
  DjsChannelType.GuildText,
  DjsChannelType.GuildAnnouncement,
  DjsChannelType.GuildForum,
  DjsChannelType.GuildMedia,
]);
export const isTextLike = (t: DjsChannelType) => TEXT_LIKE.has(t);
/** Discord sorts text-like channels above voice-like ones within a category regardless of position. */
export const sortGroup = (t: DjsChannelType) => (isTextLike(t) ? 'text' : 'voice');

/** Discord lowercases text channel names and turns spaces into dashes. */
export function effectiveChannelName(name: string, type: ChannelType): string {
  if (type === 'voice' || type === 'stage') return name;
  return name.trim().toLowerCase().replace(/\s+/g, '-');
}

// ---------- matching ----------

export interface Matchable {
  name: string;
  id?: string | undefined;
  aliases?: string[] | undefined;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, '-');

/**
 * Find a live object for a template entry. Each pool is tried in order (e.g. "same category" then "anywhere").
 * Priority: id (global) -> exact name -> alias -> normalized name -> normalized alias.
 */
export function matchOne<L extends { id: string; name: string }>(
  want: Matchable,
  pools: L[][],
  used: Set<string>,
): L | undefined {
  const all = pools.flat();
  if (want.id) {
    const byId = all.find((l) => l.id === want.id && !used.has(l.id));
    if (byId) return byId;
  }
  const names = [want.name, ...(want.aliases ?? [])];
  for (const pool of pools) {
    const free = pool.filter((l) => !used.has(l.id));
    for (const n of names) {
      const hit = free.find((l) => l.name === n);
      if (hit) return hit;
    }
    for (const n of names) {
      const hit = free.find((l) => norm(l.name) === norm(n));
      if (hit) return hit;
    }
  }
  return undefined;
}

// ---------- permissions ----------

export const bits = (perms: Permission[]) => new PermissionsBitField(perms).bitfield;
export const permNames = (b: bigint) => new PermissionsBitField(b).toArray();

export function diffPerms(label: string, live: bigint, want: bigint): string[] {
  if (live === want) return [];
  const add = permNames(want & ~live);
  const rem = permNames(live & ~want);
  const parts = [];
  if (add.length) parts.push(`+${add.join(' +')}`);
  if (rem.length) parts.push(`-${rem.join(' -')}`);
  return [`${label}: ${parts.join(' ')}`];
}

export function findRole(guild: Guild, name: string): Role | undefined {
  if (name === '@everyone') return guild.roles.everyone;
  // prefer roles we manage over bot/integration roles with the same name
  const roles = [...guild.roles.cache.values()].sort((a, b) => Number(a.managed) - Number(b.managed));
  return roles.find((r) => r.name === name) ?? roles.find((r) => norm(r.name) === norm(name));
}

export interface ResolvedOverwrite {
  id: string;
  type: OverwriteType;
  allow: bigint;
  deny: bigint;
  label: string;
}

export function resolveOverwrites(guild: Guild, list: OverwriteT[]) {
  const resolved: ResolvedOverwrite[] = [];
  const unresolved: string[] = [];
  for (const o of list) {
    if (o.user) {
      resolved.push({ id: o.user, type: OverwriteType.Member, allow: bits(o.allow), deny: bits(o.deny), label: `user:${o.user}` });
      continue;
    }
    const role = findRole(guild, o.role!);
    if (!role) {
      unresolved.push(o.role!);
      continue;
    }
    resolved.push({ id: role.id, type: OverwriteType.Role, allow: bits(o.allow), deny: bits(o.deny), label: role.name });
  }
  return { resolved, unresolved };
}

/** For apply: never write a reduced overwrite set because a role is missing. */
export function resolveStrict(guild: Guild, list: OverwriteT[]): ResolvedOverwrite[] {
  const { resolved, unresolved } = resolveOverwrites(guild, list);
  if (unresolved.length) throw new Error(`overwrite references missing role(s): ${unresolved.join(', ')}`);
  return resolved;
}

/** Human-readable diff between live overwrites and the desired set. Empty array = in sync. */
export function diffOverwrites(guild: Guild, live: PermissionOverwriteManager, want: OverwriteT[]): string[] {
  const { resolved, unresolved } = resolveOverwrites(guild, want);
  const out: string[] = unresolved.map((r) => `overwrite for "${r}" (role not created yet)`);
  const liveMap = live.cache;
  const labelOf = (id: string, type: OverwriteType) =>
    type === OverwriteType.Role ? (guild.roles.cache.get(id)?.name ?? `role:${id}`) : `user:${id}`;

  for (const w of resolved) {
    const l = liveMap.get(w.id);
    if (!l) {
      out.push(`+ overwrite ${w.label} allow[${permNames(w.allow).join(',')}] deny[${permNames(w.deny).join(',')}]`);
      continue;
    }
    out.push(...diffPerms(`overwrite ${w.label} allow`, l.allow.bitfield, w.allow));
    out.push(...diffPerms(`overwrite ${w.label} deny`, l.deny.bitfield, w.deny));
  }
  for (const [id, l] of liveMap) {
    if (!resolved.some((w) => w.id === id)) out.push(`- overwrite ${labelOf(id, l.type)}`);
  }
  return out;
}

export const toOverwriteData = (r: ResolvedOverwrite[]) =>
  r.map(({ id, type, allow, deny }) => ({ id, type, allow, deny }));

export type ManagedChannel = NonThreadGuildBasedChannel;
