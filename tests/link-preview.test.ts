import { describe, expect, it } from 'vitest';
import { firstChatLinkUrl, linkPreviewStatus, loadingChatLinkPreview } from '../shared/linkPreview';

describe('chat link preview', () => {
  it('shows a loading card for the first public link only', () => {
    expect(loadingChatLinkPreview('dekho https://example.com/a aur https://other.example/b')).toEqual({
      status: 'loading',
      url: 'https://example.com/a',
      host: 'example.com',
    });
  });

  it('never creates a card for private links', () => {
    expect(firstChatLinkUrl('http://127.0.0.1/admin')).toBeNull();
    expect(firstChatLinkUrl('http://localhost/admin')).toBeNull();
    expect(loadingChatLinkPreview('http://192.168.1.1/router')).toBeUndefined();
  });

  it('reads old and new preview states', () => {
    expect(linkPreviewStatus({ url: 'https://example.com', host: 'example.com', title: 'Old' })).toBe('ready');
    expect(linkPreviewStatus({ status: 'fallback', url: 'https://example.com', host: 'example.com' })).toBe('fallback');
    expect(linkPreviewStatus(undefined)).toBeNull();
  });
});
