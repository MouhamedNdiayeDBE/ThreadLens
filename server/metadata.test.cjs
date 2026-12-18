'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseHtmlMetadata, isPublicAddress, isPrivateIPv4, isPrivateIPv6, assertPublicUrl, extractPageMetadata, extractOembedText, extractRedditEmbedTitle, selectOembedTitle, canonicalRedditPermalink, upstreamStatusCode } = require('./metadata.cjs');

test('extracts Open Graph title, description, author and canonical URL', () => {
  const html = `<!doctype html><html><head>
    <meta content="A useful article" property="og:title">
    <meta name="description" content="A &amp; B explained">
    <meta property="article:author" content="Ada Lovelace">
    <meta property="og:image" content="/cover.png">
    <link rel="canonical" href="/article">
  </head><body><title>Fallback title</title></body></html>`;
  const result = parseHtmlMetadata(html, 'https://example.com/path');
  assert.equal(result.title, 'A useful article');
  assert.equal(result.description, 'A & B explained');
  assert.equal(result.author, 'Ada Lovelace');
  assert.equal(result.image, 'https://example.com/cover.png');
  assert.equal(result.canonicalUrl, 'https://example.com/article');
});

test('refuses ports that do not match the URL scheme', async () => {
  await assert.rejects(assertPublicUrl('https://example.com:80/path'), /port.*protocole/i);
  await assert.rejects(assertPublicUrl('http://example.com:443/path'), /port.*protocole/i);
  await assert.doesNotReject(assertPublicUrl('https://93.184.216.34:443/path'));
  await assert.doesNotReject(assertPublicUrl('http://93.184.216.34:80/path'));
});

test('blocks private, loopback and link-local IP addresses', () => {
  assert.equal(isPublicAddress('127.0.0.1'), false);
  assert.equal(isPublicAddress('10.1.2.3'), false);
  assert.equal(isPublicAddress('169.254.10.2'), false);
  assert.equal(isPublicAddress('8.8.8.8'), true);
});


test('uses JSON-LD as a fallback for title, author, date and image', () => {
  const html = `<html><head><script type="application/ld+json">
    {"@context":"https://schema.org","@type":"Article","headline":"A structured title","description":"Structured description","author":{"@type":"Person","name":"Grace Hopper"},"datePublished":"2026-12-14","image":{"url":"https://example.com/story.jpg"}}
  </script></head></html>`;
  const result = parseHtmlMetadata(html, 'https://example.com/story');
  assert.equal(result.title, 'A structured title');
  assert.equal(result.description, 'Structured description');
  assert.equal(result.author, 'Grace Hopper');
  assert.equal(result.publishedAt, '2026-12-14');
  assert.equal(result.image, 'https://example.com/story.jpg');
});

test('refuses unsupported social platforms without attempting page scraping', async () => {
  await assert.rejects(
    extractPageMetadata('https://www.instagram.com/example/', 'instagram'),
    /Aucun connecteur public de métadonnées/,
  );
});

test('blocks IPv6 local and documentation-only ranges', () => {
  assert.equal(isPublicAddress('::1'), false);
  assert.equal(isPublicAddress('fd00::1'), false);
  assert.equal(isPublicAddress('fe80::1'), false);
  assert.equal(isPublicAddress('2001:db8::1'), false);
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
});


test('discovers a same-origin JSON oEmbed endpoint from the HTML page', () => {
  const html = `<html><head>
    <link rel="alternate" type="application/json+oembed" href="/oembed?format=json">
  </head></html>`;
  const result = parseHtmlMetadata(html, 'https://example.com/article');
  assert.equal(result.oembedUrl, 'https://example.com/oembed?format=json');
});

test('recognizes common alternate publisher metadata names', () => {
  const html = `<html><head>
    <meta name="parsely-title" content="Premium article title">
    <meta name="twitter:creator" content="@editor">
    <meta name="og:image:secure_url" content="https://cdn.example.com/cover.jpg">
    <meta name="article:published" content="2026-12-15">
  </head></html>`;
  const result = parseHtmlMetadata(html, 'https://example.com/story');
  assert.equal(result.title, 'Premium article title');
  assert.equal(result.author, '@editor');
  assert.equal(result.image, 'https://cdn.example.com/cover.jpg');
  assert.equal(result.publishedAt, '2026-12-15');
});


test('extracts visible post text from X-style oEmbed HTML', () => {
  const html = '<blockquote><p>ThreadLens retrouve un contenu important <a href="https://x.com/example">pic.twitter.com/abc</a></p></blockquote>';
  assert.equal(extractOembedText(html), 'ThreadLens retrouve un contenu important pic.twitter.com/abc');
});


test('extracts the real Reddit post title from the official oEmbed HTML when title is omitted', () => {
  const embed = `<blockquote class="reddit-embed-bq">
    <a href="https://www.reddit.com/r/java/comments/17rotsg/why_do_i_get_a_nullpointerexception/">Why do I get a NullPointerException when trying to access my methods?</a>
    <br> by <a href="https://www.reddit.com/user/example/">u/example</a>
    in <a href="https://www.reddit.com/r/java/">r/java</a>
    <br><a href="https://www.reddit.com/r/java/comments/17rotsg/">View on Reddit</a>
  </blockquote>`;
  assert.equal(
    extractRedditEmbedTitle(embed, 'https://www.reddit.com/r/java/comments/17rotsg/'),
    'Why do I get a NullPointerException when trying to access my methods?',
  );
});

test('prefers the Reddit embed permalink title over a generic provider title', () => {
  const value = {
    title: 'Reddit - Dive into anything',
    html: `<blockquote class="reddit-embed-bq"><a href="https://www.reddit.com/r/java/comments/abc123/real-title/">How to fix a NullPointerException in Java</a><br><a href="https://www.reddit.com/user/demo/">u/demo</a></blockquote>`,
  };
  assert.equal(
    selectOembedTitle('reddit', value, 'https://www.reddit.com/r/java/comments/abc123/'),
    'How to fix a NullPointerException in Java',
  );
});

test('keeps an actual Reddit oEmbed title when it is provided', () => {
  assert.equal(
    selectOembedTitle('reddit', { title: 'A real post title', html: '' }, 'https://www.reddit.com/r/java/comments/abc123/'),
    'A real post title',
  );
});

test('does not mistake Reddit author or subreddit links for a post title', () => {
  const embed = `<blockquote class="reddit-embed-bq"><a href="https://www.reddit.com/user/demo/">u/demo</a><br><a href="https://www.reddit.com/r/java/">r/java</a><br><a href="https://www.reddit.com/r/java/comments/abc123/">View on Reddit</a></blockquote>`;
  assert.equal(extractRedditEmbedTitle(embed, 'https://www.reddit.com/r/java/comments/abc123/'), '');
});

test('canonicalizes Reddit post and comment permalinks for oEmbed', () => {
  assert.equal(
    canonicalRedditPermalink('https://old.reddit.com/r/Java/comments/ABC123/some_title/def456/?utm_source=share'),
    'https://www.reddit.com/r/Java/comments/ABC123/some_title/def456/',
  );
});

test('does not send Reddit permalinks without a slug straight to oEmbed', () => {
  assert.equal(canonicalRedditPermalink('https://www.reddit.com/r/java/comments/abc123/'), '');
});


test('blocks special-purpose IPv4 ranges and accepts ordinary public IPv4', () => {
  for (const address of ['0.1.2.3', '100.64.0.1', '192.0.0.9', '192.0.2.1', '192.31.196.1', '192.52.193.1', '192.88.99.1', '192.175.48.1', '198.18.0.1', '198.51.100.1', '203.0.113.1', '224.0.0.1', '240.0.0.1']) {
    assert.equal(isPrivateIPv4(address), true, address);
  }
  assert.equal(isPrivateIPv4('1.1.1.1'), false);
});

test('blocks non-global IPv6 and IPv4-mapped private IPv6', () => {
  for (const address of ['::', '::1', 'fc00::1', 'fe80::1', '2001:db8::1', '::ffff:192.168.1.1', '2002:0808:0808::1']) {
    assert.equal(isPrivateIPv6(address), true, address);
  }
  assert.equal(isPrivateIPv6('2606:4700:4700::1111'), false);
});

test('rejects localhost, local DNS names and private literal URLs before any request', async () => {
  await assert.rejects(assertPublicUrl('http://127.0.0.1/admin'), /adresses réseau privées/);
  await assert.rejects(assertPublicUrl('http://router.local/'), /adresses locales/);
  await assert.rejects(assertPublicUrl('http://service.internal/'), /adresses locales/);
  await assert.rejects(assertPublicUrl('http://[::1]/'), /adresses réseau privées/);
  await assert.rejects(assertPublicUrl('https://example.com:8443/'), /port réseau n’est pas autorisé/);
  await assert.rejects(assertPublicUrl('http://example.com:8080/'), /port réseau n’est pas autorisé/);
});


test('maps upstream service failures to explicit API gateway statuses', () => {
  assert.equal(upstreamStatusCode(404), 422);
  assert.equal(upstreamStatusCode(429), 503);
  assert.equal(upstreamStatusCode(500), 502);
  assert.equal(upstreamStatusCode(503), 502);
});
