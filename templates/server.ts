/**
 * Example target state for a small community server. `pnpm sync` diffs the live server
 * against this file; `pnpm sync --apply` makes the server match.
 *
 * Replace it with your own: either edit it by hand, or bootstrap from an existing server with
 *   pnpm snapshot --out templates/server.ts
 *
 * Rules of thumb (full reference in docs/template-reference.md):
 *  - Anything you omit is left alone. Anything you set is enforced.
 *  - Array order is enforced: roles top = highest, channels top = first.
 *  - To rename something, change `name` and keep the old name in `aliases` (or pin `id`).
 */
import { defineTemplate, type Permission } from '../src/template/schema.js';
import { rules, welcome } from './content.js';

/** Everything that lets someone post. Denying these makes a channel read-only. */
const POSTING: Permission[] = ['SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'CreatePrivateThreads'];

export default defineTemplate({
  guild: {
    // name: 'My Community',          // uncomment to manage the server name too
    systemChannel: '👋︱welcome',     // where Discord posts "X joined" messages (a channel name from this template)
  },

  // Custom emojis, uploaded from repo files. Omit `emojis` entirely to leave the server's emojis alone.
  emojis: [
    { name: 'star', file: 'assets/emojis/star.png' },
    { name: 'ok', file: 'assets/emojis/ok.png' },
  ],

  roles: [
    // Top of the list = highest in Discord's role list. The bot's own role must sit above all of these.
    { name: 'Admin', color: '#e74c3c', hoist: true, permissions: ['Administrator'] },
    {
      name: 'Moderator',
      color: '#3498db',
      hoist: true,
      mentionable: true,
      permissions: ['KickMembers', 'ModerateMembers', 'ManageMessages', 'ManageThreads', 'MentionEveryone'],
    },
    // Omitting `permissions` (and `members`) leaves those untouched on the live role.
    { name: 'Member', color: '#2ecc71' },
  ],

  categories: [
    {
      name: 'Info',
      // Category overwrites apply to every channel below that doesn't set its own.
      overwrites: [{ role: '@everyone', deny: POSTING }],
      channels: [
        { name: '👋︱welcome', topic: 'Start here', messages: [welcome] },
        { name: '📜︱rules', messages: [rules] },
        {
          name: '📢︱announcements',
          type: 'text', // 'announcement' needs a Community server
          overwrites: [
            { role: '@everyone', deny: POSTING },
            { role: 'Moderator', allow: ['SendMessages'] },
          ],
        },
      ],
    },
    {
      name: 'Community',
      channels: [
        { name: '💬︱general' },
        { name: '🖼️︱media', slowmode: 10 },
        { name: '🎮︱looking-for-group', aliases: ['lfg'] }, // an existing #lfg gets renamed instead of duplicated
      ],
    },
    {
      name: 'Staff',
      overwrites: [
        { role: '@everyone', deny: ['ViewChannel'] },
        { role: 'Moderator', allow: ['ViewChannel'] },
      ],
      channels: [{ name: '🛡️︱mod-chat' }, { name: '📋︱mod-log' }],
    },
    {
      name: 'Voice',
      channels: [
        { name: 'Lounge', type: 'voice' },
        { name: 'Gaming', type: 'voice', userLimit: 5 },
      ],
    },
  ],
});
