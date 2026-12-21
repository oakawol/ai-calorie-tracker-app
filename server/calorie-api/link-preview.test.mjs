import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLinkPreviewImage,
  extractFirstLinkUrl,
  fetchLinkPreviewData,
  fetchLinkPreviewImage,
  fetchPublicLinkResource,
  isPrivateIpAddress,
  linkUrlMayBePublic,
  normalizeLinkUrl,
  parseLinkPreviewHtml,
  resolvePublicLinkTarget,
} from './link-preview.mjs';

const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

test('first link wins and sentence punctuation is trimmed', () => {
  assert.equal(
    extractFirstLinkUrl('dekho https://example.com/page?a=1, aur https://other.example/x'),
    'https://example.com/page?a=1',
  );
  assert.equal(
    extractFirstLinkUrl('wiki https://en.wikipedia.org/wiki/Indore_(city) dekho'),
    'https://en.wikipedia.org/wiki/Indore_(city)',
  );
  assert.equal(extractFirstLinkUrl('koi link nahi'), null);
  assert.equal(normalizeLinkUrl('HTTPS://Example.COM:443/a#part'), 'https://example.com/a');
});

test('private and local targets never pass the gate', async () => {
  for (const url of [
    'http://127.0.0.1/admin',
    'http://localhost/admin',
    'http://192.168.1.1/router',
    'http://10.0.0.5/internal',
    'http://[::1]/admin',
    'https://example.com:8443/admin',
    'https://user:pass@example.com/admin',
  ]) {
    assert.equal(linkUrlMayBePublic(url), false, url);
    assert.equal(await resolvePublicLinkTarget(url, publicLookup), null, url);
  }
  assert.equal(isPrivateIpAddress('169.254.169.254'), true);
  assert.equal(isPrivateIpAddress('100.64.1.1'), true);
  assert.equal(isPrivateIpAddress('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateIpAddress('fe80::1'), true);
  assert.equal(isPrivateIpAddress('93.184.216.34'), false);
  const rebinding = await resolvePublicLinkTarget('https://example.com/', async () => [
    { address: '93.184.216.34', family: 4 },
    { address: '10.0.0.1', family: 4 },
  ]);
  assert.equal(rebinding, null);
});

test('open graph twitter and plain metadata parse in order', () => {
  const og = parseLinkPreviewHtml(`<html><head>
    <meta property="og:title" content="Badhiya &amp; Title">
    <meta property="og:description" content="Short detail here">
    <meta property="og:site_name" content="Example News">
    <meta property="og:image" content="/cover.jpg">
    <link rel="icon" href="/favicon.png">
    <title>Plain title</title></head></html>`, 'https://example.com/story');
  assert.deepEqual(og, {
    title: 'Badhiya & Title',
    description: 'Short detail here',
    siteName: 'Example News',
    imageUrl: 'https://example.com/cover.jpg',
    faviconUrl: 'https://example.com/favicon.png',
  });
  const twitter = parseLinkPreviewHtml(
    '<meta name="twitter:title" content="Tweet title"><meta name="twitter:image" content="https://cdn.example.com/a.jpg">',
    'https://example.com/post',
  );
  assert.equal(twitter.title, 'Tweet title');
  assert.equal(twitter.imageUrl, 'https://cdn.example.com/a.jpg');
  assert.equal(twitter.faviconUrl, 'https://example.com/favicon.ico');
  assert.equal(parseLinkPreviewHtml('<html><body>no title</body></html>', 'https://example.com/'), null);
});

test('redirect hops are revalidated and private hops are blocked', async () => {
  const request = async target => {
    if (target.parsed.hostname === 'example.com') {
      return { status: 302, headers: { location: 'http://127.0.0.1/secret' }, body: Buffer.alloc(0) };
    }
    return { status: 200, headers: {}, body: Buffer.from('secret') };
  };
  await assert.rejects(
    fetchPublicLinkResource('https://example.com/start', { lookup: publicLookup, request }),
    /not public/,
  );
});

test('youtube oembed gives title channel and thumbnail', async () => {
  const request = async target => {
    assert.equal(target.parsed.hostname, 'www.youtube.com');
    return {
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: Buffer.from(JSON.stringify({
        title: 'Video title',
        author_name: 'Channel name',
        thumbnail_url: 'https://i.ytimg.com/vi/abc123/hqdefault.jpg',
      })),
    };
  };
  const preview = await fetchLinkPreviewData('https://youtu.be/abc123XYZ09', { lookup: publicLookup, request });
  assert.equal(preview.title, 'Video title');
  assert.equal(preview.description, 'Channel name');
  assert.equal(preview.siteName, 'YouTube');
  assert.match(preview.imageUrl, /ytimg/);
});

test('generic page fetch returns ready preview fields', async () => {
  const request = async () => ({
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body: Buffer.from('<head><meta property="og:title" content="Repo title"><meta property="og:description" content="Repo detail"></head>'),
  });
  const preview = await fetchLinkPreviewData('https://github.com/oakawol/example', { lookup: publicLookup, request });
  assert.equal(preview.title, 'Repo title');
  assert.equal(preview.host, 'github.com');
});

test('preview image validation accepts real images and rejects script svg', async () => {
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(32),
  ]);
  assert.equal(detectLinkPreviewImage(png).mimeType, 'image/png');
  assert.equal(detectLinkPreviewImage(Buffer.from('<svg><script>alert(1)</script></svg>')), null);
  const fetched = await fetchLinkPreviewImage('https://example.com/cover.png', {
    lookup: publicLookup,
    request: async () => ({ status: 200, headers: { 'content-type': 'image/png' }, body: png }),
  });
  assert.equal(fetched.mimeType, 'image/png');
  const rejected = await fetchLinkPreviewImage('https://example.com/cover.svg', {
    lookup: publicLookup,
    request: async () => ({ status: 200, headers: { 'content-type': 'image/svg+xml' }, body: Buffer.from('<svg><script>alert(1)</script></svg>') }),
  });
  assert.equal(rejected, null);
});

test('round36 first ineligible link second eligible wins', () => {
  assert.equal(
    extractFirstLinkUrl('dekho http://127.0.0.1/admin aur https://example.com/page'),
    'https://example.com/page',
  );
  assert.equal(
    extractFirstLinkUrl('dekho https://user:pass@example.com/a aur https://example.org/b'),
    'https://example.org/b',
  );
  assert.equal(
    extractFirstLinkUrl('dekho https://example.com:8443/a aur https://example.org/b'),
    'https://example.org/b',
  );
  assert.equal(
    extractFirstLinkUrl('dekho http://localhost:3000/a aur https://example.org/b'),
    'https://example.org/b',
  );
  assert.equal(
    extractFirstLinkUrl('https://example.com/a https://example.org/b'),
    'https://example.com/a',
  );
  assert.equal(extractFirstLinkUrl('http://127.0.0.1/admin http://localhost/x'), null);
});
