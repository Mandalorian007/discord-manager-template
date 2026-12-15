/**
 * Bot-managed messages. Edit the text here, run `pnpm sync` to see the diff, then
 * `pnpm sync --apply` edits the bot's existing message in place (no repost, no lost pins).
 *
 * Tips:
 *  - Link a channel with <#channelId>, a role with <@&roleId>. Find ids with Developer Mode → Copy ID.
 *  - `-# text` renders as small grey text; normal Discord markdown works in descriptions and fields.
 *  - `image` takes a repo-relative file (uploaded with the message) or an https URL.
 */
import type { TemplateInput } from '../src/template/schema.js';

type MessageInput = NonNullable<NonNullable<TemplateInput['channels']>[number]['messages']>[number];

export const welcome: MessageInput = {
  embeds: [
    {
      title: '👋 Welcome!',
      description: [
        'Glad you made it. A few things to get you going:',
        '',
        '• Read the rules in the next channel down.',
        '• Say hi in general.',
        '• Ping a **Moderator** if you need anything.',
        '',
        '-# This message is managed from templates/content.ts',
      ].join('\n'),
      color: '#5865f2',
      image: 'assets/example-banner.png',
    },
  ],
};

export const rules: MessageInput = {
  embeds: [
    {
      title: '📜 Server rules',
      color: '#e67e22',
      fields: [
        { name: '1. Be kind', value: 'No harassment, hate speech or personal attacks.' },
        { name: '2. Keep it on topic', value: 'Use the channel that fits. Off-topic goes in general.' },
        { name: '3. No spam or self-promo', value: 'Ask a Moderator first.' },
        { name: '4. Moderators have the final say', value: 'Disagree? DM them, not the channel.' },
      ],
      footer: 'Breaking the rules can get you muted, kicked or banned.',
    },
  ],
};
