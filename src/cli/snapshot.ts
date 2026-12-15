/**
 * pnpm snapshot [--out file.ts|file.json] [--no-ids]
 *
 * Exports the live guild as a template. Use it to bootstrap templates/server.ts from an
 * existing server, or to back up state before a big migration. Prints to stdout by default.
 */
import { writeFileSync } from 'node:fs';
import {
  ChannelType as DjsChannelType,
  OverwriteType,
  type CategoryChannel,
  type Guild,
  type PermissionOverwriteManager,
} from 'discord.js';
import { flagValue, hasFlag, withGuild } from '../client.js';
import { permNames, templateChannelType, type ManagedChannel } from '../sync/resolve.js';
import type { TemplateInput } from '../template/schema.js';

const out = flagValue('--out');
const withIds = !hasFlag('--no-ids');

function overwrites(guild: Guild, mgr: PermissionOverwriteManager) {
  return [...mgr.cache.values()].map((o) => ({
    ...(o.type === OverwriteType.Role
      ? { role: o.id === guild.id ? '@everyone' : (guild.roles.cache.get(o.id)?.name ?? o.id) }
      : { user: o.id }),
    allow: permNames(o.allow.bitfield),
    deny: permNames(o.deny.bitfield),
  }));
}

function channel(guild: Guild, c: ManagedChannel) {
  const type = templateChannelType(c.type);
  if (!type) return undefined; // e.g. media/directory channels
  const l = c as unknown as Record<string, unknown>;
  const locked = c.parent && 'permissionsLocked' in c && c.permissionsLocked;
  return {
    name: c.name,
    ...(withIds && { id: c.id }),
    type,
    ...(typeof l.topic === 'string' && l.topic && { topic: l.topic }),
    ...(l.nsfw === true && { nsfw: true }),
    ...(typeof l.rateLimitPerUser === 'number' && l.rateLimitPerUser > 0 && { slowmode: l.rateLimitPerUser }),
    ...(typeof l.userLimit === 'number' && l.userLimit > 0 && { userLimit: l.userLimit }),
    ...(c.type === DjsChannelType.GuildForum && c.availableTags.length > 0 && {
      tags: c.availableTags.map((t) =>
        t.emoji?.name || t.moderated ? { name: t.name, ...(t.emoji?.name && { emoji: t.emoji.name }), ...(t.moderated && { moderated: true }) } : t.name,
      ),
    }),
    ...(!locked && { overwrites: overwrites(guild, c.permissionOverwrites) }),
  };
}

function snapshot(guild: Guild): TemplateInput {
  const chans = [...guild.channels.cache.values()].filter((c): c is ManagedChannel => !c.isThread());
  // Discord display order: text-like above voice-like, then by rawPosition
  const byPos = (a: ManagedChannel, b: ManagedChannel) => {
    const g = (c: ManagedChannel) => (c.type === DjsChannelType.GuildVoice || c.type === DjsChannelType.GuildStageVoice ? 1 : 0);
    return g(a) - g(b) || a.rawPosition - b.rawPosition;
  };
  const childrenOf = (id: string | null) =>
    chans
      .filter((c) => c.type !== DjsChannelType.GuildCategory && c.parentId === id)
      .sort(byPos)
      .map((c) => channel(guild, c))
      .filter((c) => c !== undefined);

  return {
    guild: { name: guild.name, ...(guild.systemChannel && { systemChannel: guild.systemChannel.name }) },
    everyone: { permissions: permNames(guild.roles.everyone.permissions.bitfield) },
    roles: [...guild.roles.cache.values()]
      .filter((r) => !r.managed && r.id !== guild.id)
      .sort((a, b) => b.position - a.position)
      .map((r) => ({
        name: r.name,
        ...(withIds && { id: r.id }),
        color: `#${r.colors.primaryColor.toString(16).padStart(6, '0')}`,
        hoist: r.hoist,
        mentionable: r.mentionable,
        permissions: permNames(r.permissions.bitfield),
      })),
    ...(guild.emojis.cache.size > 0 && {
      emojis: [...guild.emojis.cache.values()].map((e) => ({ name: e.name ?? '', ...(withIds && { id: e.id }) })),
    }),
    channels: childrenOf(null),
    categories: chans
      .filter((c): c is CategoryChannel => c.type === DjsChannelType.GuildCategory)
      .sort((a, b) => a.rawPosition - b.rawPosition)
      .map((cat) => ({
        name: cat.name,
        ...(withIds && { id: cat.id }),
        overwrites: overwrites(guild, cat.permissionOverwrites),
        channels: childrenOf(cat.id),
      })),
  };
}

await withGuild(async (guild) => {
  const data = snapshot(guild);
  const json = JSON.stringify(data, null, 2);
  if (!out) return console.log(json);
  const body = out.endsWith('.json')
    ? json + '\n'
    : `// Snapshot of "${guild.name}" (${guild.id}) taken ${new Date().toISOString()}\n` +
      `import { defineTemplate } from '../src/template/schema.js';\n\nexport default defineTemplate(${json});\n`;
  writeFileSync(out, body);
  console.error(`wrote ${out}`);
});
