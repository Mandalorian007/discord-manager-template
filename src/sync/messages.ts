import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import type { APIEmbed, AttachmentPayload, Embed, Guild, Message } from 'discord.js';
import type { EmbedT, MessageT } from '../template/schema.js';
import { effectiveChannelName } from './resolve.js';
import type { Matches, Op, PlanOptions } from './plan.js';

const isUrl = (s: string) => /^https?:\/\//.test(s);

/**
 * Local images are uploaded as attachments named <stem>-<hash8><ext>. The content hash in the
 * name means a changed image shows up as a diff (the live embed's image URL ends in that name).
 */
function localImage(path: string): { name: string; data: Buffer } {
  const data = readFileSync(resolve(process.cwd(), path));
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 8);
  const ext = extname(path);
  return { name: `${basename(path, ext)}-${hash}${ext}`.toLowerCase().replace(/[^a-z0-9._-]/g, '-'), data };
}

const imageKey = (img: string | undefined) => (img === undefined ? undefined : isUrl(img) ? img : localImage(img).name);

/** Live embed image: attachment images come back as CDN URLs; compare by filename. */
function liveImageKey(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return /discordapp\.(com|net)$/.test(u.hostname) && u.pathname.includes('/attachments/') ? basename(u.pathname) : url;
  } catch {
    return url;
  }
}

const parseColor = (c: string | number | undefined) =>
  c === undefined ? undefined : typeof c === 'number' ? c : parseInt(c.replace('#', ''), 16);

/** Canonical comparable shape. Discord trims surrounding whitespace, so we do too. */
interface Canon {
  content: string;
  embeds: {
    title?: string;
    description?: string;
    url?: string;
    color?: number;
    fields: { name: string; value: string; inline: boolean }[];
    footer?: string;
    image?: string;
  }[];
}

const t = (s: string | null | undefined) => (s == null || s.trim() === '' ? undefined : s.trim());

function canonDesired(m: MessageT): Canon {
  return {
    content: m.content?.trim() ?? '',
    embeds: (m.embeds ?? []).map((e) => ({
      title: t(e.title),
      description: t(e.description),
      url: t(e.url),
      color: parseColor(e.color),
      fields: (e.fields ?? []).map((f) => ({ name: f.name.trim(), value: f.value.trim(), inline: f.inline })),
      footer: t(e.footer),
      image: imageKey(e.image),
    })),
  };
}

function canonLive(m: Message): Canon {
  return {
    content: m.content.trim(),
    embeds: m.embeds.map((e: Embed) => ({
      title: t(e.title),
      description: t(e.description),
      url: t(e.url),
      color: e.color ?? undefined,
      fields: e.fields.map((f) => ({ name: f.name.trim(), value: f.value.trim(), inline: Boolean(f.inline) })),
      footer: t(e.footer?.text),
      image: liveImageKey(e.image?.url),
    })),
  };
}

const stable = (x: unknown) => JSON.stringify(x, (_k, v) => (v === undefined ? undefined : v));
const preview = (s: string | undefined, n = 60) => (s ? JSON.stringify(s.length > n ? `${s.slice(0, n)}…` : s) : '(none)');

function diffCanon(live: Canon, want: Canon): string[] {
  const out: string[] = [];
  if (live.content !== want.content) out.push(`content: ${preview(live.content)} -> ${preview(want.content)}`);
  const n = Math.max(live.embeds.length, want.embeds.length);
  for (let i = 0; i < n; i++) {
    const l = live.embeds[i];
    const w = want.embeds[i];
    if (!l) out.push(`+ embed[${i}] ${preview(w!.title)}`);
    else if (!w) out.push(`- embed[${i}] ${preview(l.title)}`);
    else
      for (const k of ['title', 'description', 'url', 'color', 'fields', 'footer', 'image'] as const) {
        if (stable(l[k]) !== stable(w[k]))
          out.push(`embed[${i}].${k}: ${k === 'fields' || k === 'color' ? 'changed' : `${preview(l[k] as string)} -> ${preview(w[k] as string)}`}`);
      }
  }
  return out;
}

function toEmbed(e: EmbedT): APIEmbed {
  const color = parseColor(e.color);
  return {
    ...(e.title && { title: e.title }),
    ...(e.description && { description: e.description }),
    ...(e.url && { url: e.url }),
    ...(color !== undefined && { color }),
    ...(e.fields?.length && { fields: e.fields }),
    ...(e.footer && { footer: { text: e.footer } }),
    ...(e.image && { image: { url: isUrl(e.image) ? e.image : `attachment://${localImage(e.image).name}` } }),
  };
}

function payload(m: MessageT, forEdit: boolean) {
  const files: AttachmentPayload[] = (m.embeds ?? [])
    .filter((e) => e.image && !isUrl(e.image))
    .map((e) => {
      const img = localImage(e.image!);
      return { attachment: img.data, name: img.name };
    });
  return {
    // on edit, '' clears old content; on send, omit it
    ...(m.content ? { content: m.content } : forEdit ? { content: '' } : {}),
    embeds: (m.embeds ?? []).map(toEmbed),
    files,
    // on edit, drop previous attachments so only the current images remain
    ...(forEdit && { attachments: [] }),
    // guides must never ping anyone
    allowedMentions: { parse: [] as never[] },
  };
}

export async function planMessages(guild: Guild, m: Matches, opts: PlanOptions): Promise<Op[]> {
  const ops: Op[] = [];
  const botId = guild.client.user.id;
  for (const { def } of m.desiredChannels) {
    if (!def.messages) continue;
    const name = effectiveChannelName(def.name, def.type);
    const live = m.channels.get(def);
    if (!live) {
      ops.push({ kind: 'info', target: `#${name}`, changes: [`${def.messages.length} message(s) will be posted after the channel is created`] });
      continue;
    }
    if (!live.isTextBased()) {
      ops.push({ kind: 'warn', target: `#${live.name}`, changes: ['messages are only supported on text-based channels'] });
      continue;
    }
    const fetched = await live.messages.fetch({ limit: 100 });
    const mine = [...fetched.values()]
      .filter((x) => x.author.id === botId && !x.system) // skip system notices (e.g. "bot joined")
      .sort((a, b) => a.createdTimestamp - b.createdTimestamp);

    def.messages.forEach((want, i) => {
      const cur = mine[i];
      const target = `message ${i + 1} in #${live.name}`;
      if (!cur) {
        const c = canonDesired(want);
        ops.push({
          kind: 'create',
          target,
          changes: [...(c.content ? [`content: ${preview(c.content)}`] : []), ...c.embeds.map((e, j) => `embed[${j}] ${preview(e.title)}`)],
          run: () => live.send(payload(want, false)),
        });
        return;
      }
      const changes = diffCanon(canonLive(cur), canonDesired(want));
      if (changes.length) ops.push({ kind: 'update', target, changes, run: () => cur.edit(payload(want, true)) });
    });

    for (const extra of mine.slice(def.messages.length)) {
      ops.push({
        kind: opts.prune ? 'delete' : 'info',
        target: `extra bot message in #${live.name}${opts.prune ? '' : ' (--prune deletes)'}`,
        changes: [preview(extra.embeds[0]?.title ?? extra.content)],
        ...(opts.prune && { run: () => extra.delete() }),
      });
    }
  }
  return ops;
}
