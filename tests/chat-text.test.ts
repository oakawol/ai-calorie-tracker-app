import { describe, expect, it } from 'vitest';
import { mergeChatMessages, parseChatMarkdown } from '../shared/chatText';

describe('chat markdown', () => {
  it('renders bold without raw stars and cleans lists and headings', () => {
    const segments = parseChatMarkdown('## Plan\nAbhi **15 g** protein hua hai.\n- **Paneer** khao\n1. Water piyo');
    expect(segments.map(segment => segment.text).join('')).toBe('Plan\nAbhi 15 g protein hua hai.\n• Paneer khao\n1. Water piyo');
    expect(segments.find(segment => segment.text === '15 g')?.bold).toBe(true);
    expect(segments.some(segment => segment.text.includes('**'))).toBe(false);
  });
});

describe('chat message merge', () => {
  it('replaces optimistic bubble with server turn and never duplicates retry', () => {
    const optimistic = { id: 'local-abc', clientMessageId: 'abc', role: 'user' as const, content: 'Monster peelu kya', createdAt: 1 };
    const serverUser = { id: 'server-user', clientMessageId: 'abc', role: 'user' as const, content: 'Monster peelu kya', createdAt: 2 };
    const reply = { id: 'server-reply', clientMessageId: 'abc:reply', role: 'assistant' as const, content: 'Kabhi kabhi chalega.', createdAt: 3 };
    const once = mergeChatMessages([optimistic], [serverUser, reply]);
    const twice = mergeChatMessages(once, [serverUser, reply]);
    expect(twice).toHaveLength(2);
    expect(twice.filter(message => message.role === 'user')).toHaveLength(1);
  });
  it('keeps same text sent later with a new client id', () => {
    const first = { id: 'one', clientMessageId: 'one', role: 'user' as const, content: 'hi', createdAt: 1 };
    const second = { id: 'two', clientMessageId: 'two', role: 'user' as const, content: 'hi', createdAt: 2 };
    expect(mergeChatMessages([first], [second])).toHaveLength(2);
  });
});
