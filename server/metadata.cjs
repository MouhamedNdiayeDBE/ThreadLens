'use strict';

const { lookup } = require('node:dns/promises');
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');

const MAX_HTML_BYTES = 1_200_000;
const REQUEST_TIMEOUT_MS = 8_000;
const TOTAL_EXTRACTION_TIMEOUT_MS = 15_000;
const DNS_TIMEOUT_MS = 3_000;
const MAX_REDIRECTS = 3;

function metadataError(message, statusCode = 422) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function upstreamStatusCode(status) {
  if (status === 429) return 503;
  return status >= 500 ? 502 : 422;
}

function decodeEntities(value) {
  return String(value ?? '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, Number(n))))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(0x10ffff, parseInt(n, 16))))
    .replace(/\s+/g, ' ')
    .trim();
}

function stripMarkup(value) {
  return decodeEntities(String(value ?? '').replace(/<[^>]*>/g, ' ')).slice(0, 2000);
}

function ipv4Number(address) {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return (((parts[0] * 256 + parts[1]) * 256 + parts[2]) * 256 + parts[3]) >>> 0;
}

function inV4Range(value, network, prefix) {
  const ip = ipv4Number(value);
  const base = ipv4Number(network);
  if (ip === null || base === null) return true;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ip & mask) === (base & mask);
}

function isPrivateIPv4(address) {
  if (net.isIP(address) !== 4) return true;
  // RFC 6890 special-purpose, private, loopback, link-local, documentation,
  // benchmarking, multicast and reserved ranges. Conservative by design.
  const denied = [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
    ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
    ['192.31.196.0', 24], ['192.52.193.0', 24], ['192.88.99.0', 24],
    ['192.168.0.0', 16], ['192.175.48.0', 24], ['198.18.0.0', 15], ['198.51.100.0', 24],
    ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
  ];
  return denied.some(([network, prefix]) => inV4Range(address, network, prefix));
}

function expandIPv6(address) {
  let value = address.toLowerCase().split('%')[0];
  if (value.includes('.')) {
    const lastColon = value.lastIndexOf(':');
    const v4 = value.slice(lastColon + 1);
    const n = ipv4Number(v4);
    if (n === null) return null;
    value = `${value.slice(0, lastColon)}:${((n >>> 16) & 0xffff).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const sections = value.split('::');
  if (sections.length > 2) return null;
  const left = sections[0] ? sections[0].split(':') : [];
  const right = sections.length === 2 && sections[1] ? sections[1].split(':') : [];
  if ([...left, ...right].some((part) => !/^[\da-f]{1,4}$/.test(part))) return null;
  const missing = 8 - left.length - right.length;
  if ((sections.length === 1 && missing !== 0) || (sections.length === 2 && missing < 1)) return null;
  return [...left, ...Array(missing).fill('0'), ...right].map((part) => parseInt(part, 16));
}

function isPrivateIPv6(address) {
  if (net.isIP(address) !== 6) return true;
  const groups = expandIPv6(address);
  if (!groups || groups.length !== 8) return true;
  const allZero = groups.every((part) => part === 0);
  if (allZero || (groups[0] === 0 && groups.slice(1, 7).every((part) => part === 0) && groups[7] === 1)) return true;

  // IPv4-mapped IPv6 (::ffff:a.b.c.d) must inherit the IPv4 decision.
  if (groups.slice(0, 5).every((part) => part === 0) && groups[5] === 0xffff) {
    const n = ((groups[6] << 16) | groups[7]) >>> 0;
    const mappedV4 = [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
    return isPrivateIPv4(mappedV4);
  }

  const first = groups[0];
  // Accept only global unicast IPv6 (2000::/3), then exclude special-purpose
  // allocations and transition mechanisms which can conceal private IPv4.
  if ((first & 0xe000) !== 0x2000) return true;
  if (first === 0x2001 && groups[1] <= 0x01ff) return true; // IETF special-purpose /23
  if (first === 0x2001 && groups[1] === 0x0db8) return true; // documentation
  if (first === 0x2002) return true; // 6to4 embeds IPv4
  if (first === 0x0064 && groups[1] === 0xff9b) return true; // NAT64 well-known prefix
  return false;
}

function isPublicAddress(address) {
  const type = net.isIP(address);
  if (type === 4) return !isPrivateIPv4(address);
  if (type === 6) return !isPrivateIPv6(address);
  return false;
}

function lookupWithTimeout(hostname, deadlineAt = Date.now() + DNS_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const remaining = Math.min(DNS_TIMEOUT_MS, deadlineAt - Date.now());
    if (remaining <= 0) return reject(new Error('Le délai global d’extraction est dépassé.'));
    const timeout = setTimeout(() => reject(metadataError('La résolution DNS a expiré.', 504)), remaining);
    lookup(hostname, { all: true, verbatim: true }).then(
      (records) => { clearTimeout(timeout); resolve(records); },
      (error) => { clearTimeout(timeout); reject(error); },
    );
  });
}

async function assertPublicUrl(raw, deadlineAt = Date.now() + TOTAL_EXTRACTION_TIMEOUT_MS) {
  let url;
  try { url = new URL(raw); } catch { throw new Error('URL invalide.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Seuls les liens HTTP et HTTPS sont acceptés.');
  if (url.username || url.password) throw new Error('Les liens avec identifiants ne sont pas acceptés.');
  const expectedPort = url.protocol === 'https:' ? '443' : '80';
  if (url.port && url.port !== expectedPort) throw new Error('Ce port réseau n’est pas autorisé pour ce protocole.');

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Les adresses locales ne peuvent pas être analysées.');
  }

  const ipType = net.isIP(hostname);
  let records;
  if (ipType) {
    if (!isPublicAddress(hostname)) throw new Error('Les adresses réseau privées ne peuvent pas être analysées.');
    records = [{ address: hostname, family: ipType }];
  } else {
    try {
      records = await lookupWithTimeout(hostname, deadlineAt);
    } catch (error) {
      const timedOut = error?.statusCode === 504 || /délai global|DNS a expiré/i.test(error?.message || '');
      throw metadataError(
        timedOut ? 'La résolution DNS a dépassé le délai autorisé.' : 'Le domaine ne peut pas être résolu actuellement.',
        timedOut ? 504 : 422,
      );
    }
    if (!records.length || records.some((record) => !isPublicAddress(record.address))) {
      throw new Error('Cette adresse ne pointe pas uniquement vers un serveur public.');
    }
  }

  url.hash = '';
  // On retourne l'adresse DNS validée pour l'épingler pendant la requête HTTP :
  // cela évite une seconde résolution vulnérable au DNS rebinding.
  return { url, address: records[0].address, family: records[0].family };
}

function requestResolved(resolved, accept, remainingMs = REQUEST_TIMEOUT_MS) {
  const { url, address, family } = resolved;
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const transport = url.protocol === 'https:' ? https : http;
  const options = {
    protocol: url.protocol,
    hostname,
    port: url.port || (url.protocol === 'https:' ? 443 : 80),
    path: `${url.pathname || '/'}${url.search}`,
    method: 'GET',
    headers: {
      Accept: accept,
      'Accept-Encoding': 'identity',
      'User-Agent': 'ThreadLens/1.0 (+user-initiated public metadata extraction)',
    },
    lookup: (_host, lookupOptions, callback) => {
      if (lookupOptions && lookupOptions.all) callback(null, [{ address, family }]);
      else callback(null, address, family);
    },
  };
  if (url.protocol === 'https:' && !net.isIP(hostname)) options.servername = hostname;

  return new Promise((resolve, reject) => {
    let settled = false;
    let deadline;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      reject(error);
    };
    const request = transport.request(options, (incoming) => {
      const status = incoming.statusCode || 0;
      const headers = {
        get(name) {
          const value = incoming.headers[String(name).toLowerCase()];
          return Array.isArray(value) ? value.join(', ') : value || null;
        },
      };
      const declared = Number(headers.get('content-length') || 0);
      if (declared > MAX_HTML_BYTES) {
        incoming.destroy();
        request.destroy();
        fail(new Error('La page est trop volumineuse pour être analysée.'));
        return;
      }
      const chunks = [];
      let total = 0;
      incoming.on('data', (chunk) => {
        total += chunk.length;
        if (total > MAX_HTML_BYTES) {
          incoming.destroy();
          request.destroy();
          fail(new Error('La page est trop volumineuse pour être analysée.'));
          return;
        }
        chunks.push(chunk);
      });
      incoming.on('end', () => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        resolve({
          status,
          ok: status >= 200 && status < 300,
          headers,
          text: Buffer.concat(chunks).toString('utf8'),
        });
      });
      incoming.on('error', (error) => { clearTimeout(deadline); fail(error); });
    });
    deadline = setTimeout(() => request.destroy(metadataError('Le délai de connexion au site source est dépassé.', 504)), remainingMs);
    request.setTimeout(remainingMs, () => request.destroy(metadataError('Le délai de connexion au site source est dépassé.', 504)));
    request.on('error', (error) => {
      clearTimeout(deadline);
      if (!Number.isInteger(error.statusCode)) error.statusCode = error.code === 'ETIMEDOUT' ? 504 : 502;
      fail(error);
    });
    request.end();
  });
}

async function safeFetch(rawUrl, accept = 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5', deadlineAt = Date.now() + TOTAL_EXTRACTION_TIMEOUT_MS) {
  let resolved = await assertPublicUrl(rawUrl, deadlineAt);
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 0) throw metadataError('Le délai global d’extraction est dépassé.', 504);
    const response = await requestResolved(resolved, accept, Math.min(REQUEST_TIMEOUT_MS, remainingMs));
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location || redirect === MAX_REDIRECTS) throw new Error('Trop de redirections.');
      resolved = await assertPublicUrl(new URL(location, resolved.url).href, deadlineAt);
      continue;
    }
    return { response, url: resolved.url };
  }
  throw new Error('Impossible de suivre cette adresse.');
}

async function readLimitedText(response) {
  if (typeof response.text === 'string') return response.text;
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_HTML_BYTES) {
        await reader.cancel();
        throw new Error('La page est trop volumineuse pour être analysée.');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseAttributes(tag) {
  const attrs = {};
  const re = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const match of tag.matchAll(re)) attrs[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '');
  return attrs;
}

function parseJsonLd(html) {
  const candidates = [];
  const collect = (value, depth = 0) => {
    if (depth > 8 || value == null) return;
    if (Array.isArray(value)) {
      for (const entry of value) collect(entry, depth + 1);
      return;
    }
    if (typeof value !== 'object') return;
    candidates.push(value);
    if (value['@graph']) collect(value['@graph'], depth + 1);
    if (value.mainEntity) collect(value.mainEntity, depth + 1);
    if (value.mainEntityOfPage && typeof value.mainEntityOfPage === 'object') collect(value.mainEntityOfPage, depth + 1);
  };

  const scripts = html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const match of scripts) {
    try { collect(JSON.parse(match[1].trim())); } catch { /* JSON-LD invalide : les balises Open Graph restent utilisables. */ }
  }

  const find = (...keys) => {
    for (const key of keys) {
      const found = candidates.map((value) => value[key]).find((value) => value != null && value !== '');
      if (found != null) return found;
    }
    return '';
  };
  const authorValue = find('author', 'creator');
  const imageValue = find('image', 'thumbnailUrl');
  const firstName = (value) => {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return firstName(value[0]);
    return value && typeof value === 'object' ? (value.name || value.alternateName || '') : '';
  };
  const image = typeof imageValue === 'string' ? imageValue : Array.isArray(imageValue) ? firstName(imageValue[0]) : imageValue?.url || imageValue?.contentUrl || '';
  return {
    title: stripMarkup(find('headline', 'name', 'title')),
    description: stripMarkup(find('description', 'abstract')),
    author: stripMarkup(firstName(authorValue)),
    image: typeof image === 'string' ? image : '',
    publishedAt: stripMarkup(find('datePublished', 'dateCreated', 'uploadDate', 'dateModified')),
  };
}

function safeHttpUrl(raw, base) {
  if (!raw) return '';
  try {
    const url = new URL(raw, base);
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
    if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal')) return '';
    const ipType = net.isIP(hostname);
    if (ipType && !isPublicAddress(hostname)) return '';
    return url.href;
  } catch { return ''; }
}

function parseHtmlMetadata(html, pageUrl) {
  const meta = {};
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = parseAttributes(match[0]);
    const key = (attrs.property || attrs.name || attrs.itemprop || '').toLowerCase();
    if (key && attrs.content && !meta[key]) meta[key] = stripMarkup(attrs.content);
  }
  const titleTag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '';
  const jsonLd = parseJsonLd(html);
  const get = (...keys) => keys.map((key) => meta[key]).find(Boolean) || '';
  const canonicalTag = [...html.matchAll(/<link\b[^>]*>/gi)]
    .map((match) => parseAttributes(match[0]))
    .find((attrs) => (attrs.rel || '').toLowerCase().split(/\s+/).includes('canonical'));
  const canonicalUrl = safeHttpUrl(canonicalTag?.href || pageUrl, pageUrl) || pageUrl;
  const oembedTag = [...html.matchAll(/<link\b[^>]*>/gi)]
    .map((match) => parseAttributes(match[0]))
    .find((attrs) => (attrs.rel || '').toLowerCase().split(/\s+/).includes('alternate') && /application\/json\+oembed/i.test(attrs.type || ''));
  const oembedUrl = safeHttpUrl(oembedTag?.href || '', pageUrl);
  const title = get('og:title', 'twitter:title', 'parsely-title', 'dc.title', 'title') || jsonLd.title || stripMarkup(titleTag);
  const description = get('og:description', 'twitter:description', 'description', 'dc.description', 'article:summary', 'summary', 'abstract') || jsonLd.description;
  const siteName = get('og:site_name', 'application-name', 'al:android:app_name', 'og:site_name');
  const author = get('article:author', 'author', 'twitter:creator', 'parsely-author', 'dc.creator', 'sailthru.author', 'byl') || jsonLd.author;
  const image = safeHttpUrl(get('og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src', 'image', 'thumbnail') || jsonLd.image, pageUrl);
  const publishedAt = get('article:published_time', 'article:published', 'og:published_time', 'datepublished', 'pubdate', 'date', 'parsely-pub-date', 'dc.date', 'date.created') || jsonLd.publishedAt;
  return {
    title: stripMarkup(title).slice(0, 300),
    description: stripMarkup(description).slice(0, 5000),
    siteName: stripMarkup(siteName).slice(0, 200),
    author: stripMarkup(author).slice(0, 200),
    image,
    publishedAt: stripMarkup(publishedAt).slice(0, 100),
    canonicalUrl,
    oembedUrl,
    source: 'open-graph',
  };
}

function oembedEndpoint(platform, originalUrl) {
  const templates = {
    youtube: 'https://www.youtube.com/oembed',
    tiktok: 'https://www.tiktok.com/oembed',
    reddit: 'https://www.reddit.com/oembed',
    x: 'https://publish.twitter.com/oembed',
  };
  const base = templates[platform];
  if (!base) return null;
  const endpoint = new URL(base);
  endpoint.searchParams.set('url', originalUrl);
  if (platform === 'youtube' || platform === 'tiktok' || platform === 'reddit') endpoint.searchParams.set('format', 'json');
  if (platform === 'x') endpoint.searchParams.set('omit_script', 'true');
  return endpoint.href;
}

function extractOembedText(embedHtml) {
  if (typeof embedHtml !== 'string' || !embedHtml) return '';
  const paragraphs = [...embedHtml.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((match) => stripMarkup(match[1]))
    .filter(Boolean);
  return (paragraphs.join(' ') || stripMarkup(embedHtml)).replace(/\s+/g, ' ').trim().slice(0, 5000);
}

function redditPostId(rawUrl) {
  try {
    const url = new URL(rawUrl);
    const match = url.pathname.match(/\/comments\/([a-z0-9]+)/i) ||
      (/(^|\.)redd\.it$/i.test(url.hostname) ? url.pathname.match(/^\/([a-z0-9]+)/i) : null);
    return match?.[1]?.toLowerCase() || '';
  } catch { return ''; }
}

function isGenericRedditTitle(value) {
  const normalized = stripMarkup(value).toLowerCase().replace(/[.!:：—–-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return !normalized || [
    'reddit', 'reddit dive into anything', 'dive into anything',
    'reddit share', 'share on reddit', 'view on reddit', 'reddit embed',
  ].includes(normalized);
}

/**
 * Reddit's oEmbed response may omit `title` while its official embed HTML
 * still contains the post permalink as an anchor. Extract only the anchor
 * that points to the same Reddit submission; never use the author/subreddit
 * or the generic "View on Reddit" link as a title.
 */
function extractRedditEmbedTitle(embedHtml, originalUrl) {
  if (typeof embedHtml !== 'string' || !embedHtml) return '';
  const blockquote = embedHtml.match(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/i)?.[1] || embedHtml;
  const wantedId = redditPostId(originalUrl);
  const anchors = [...blockquote.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)];
  const candidates = anchors.map((match) => {
    const end = match[0].indexOf('>');
    const attrs = parseAttributes(end >= 0 ? match[0].slice(0, end + 1) : match[0]);
    const text = stripMarkup(match[1]).replace(/\s+/g, ' ').trim();
    const href = safeHttpUrl(attrs.href || '', originalUrl);
    let path = '';
    try { path = href ? new URL(href).pathname : ''; } catch { /* invalid href */ }
    const linkedId = path.match(/\/comments\/([a-z0-9]+)/i)?.[1]?.toLowerCase() || '';
    return { text, linkedId, isSubmission: Boolean(linkedId) };
  }).filter((entry) => entry.text && !isGenericRedditTitle(entry.text));

  const matching = candidates.find((entry) => entry.isSubmission && (!wantedId || entry.linkedId === wantedId));
  if (matching) return matching.text.slice(0, 300);
  const anySubmission = candidates.find((entry) => entry.isSubmission);
  return anySubmission?.text.slice(0, 300) || '';
}

function selectOembedTitle(platform, value, originalUrl) {
  const declared = stripMarkup(value?.title || '');
  if (platform !== 'reddit') return declared;
  if (!isGenericRedditTitle(declared)) return declared.slice(0, 300);
  return extractRedditEmbedTitle(value?.html || '', originalUrl);
}

function canonicalRedditPermalink(rawUrl) {
  try {
    const url = new URL(rawUrl);
    const match = url.pathname.match(/^\/r\/([^/]+)\/comments\/([a-z0-9]+)(?:\/([^/]+))?(?:\/([a-z0-9]+))?\/?$/i);
    // Reddit oEmbed n'accepte pas les permaliens sans slug. Il faut d'abord
    // résoudre ces URL (ainsi que /s/ et redd.it) via leur redirection HTTP.
    if (!match || !match[3]) return '';
    const [, subreddit, postId, slug, commentId] = match;
    const path = `/r/${subreddit}/comments/${postId}/${slug || ''}${commentId ? `/${commentId}` : ''}/`;
    return `https://www.reddit.com${path}`;
  } catch { return ''; }
}

async function resolveRedditPermalink(rawUrl, deadlineAt) {
  const canonical = canonicalRedditPermalink(rawUrl);
  if (canonical) return canonical;
  // Resolve user-shared redd.it and legacy /comments/{id} links through
  // ordinary HTTP redirects before calling Reddit's supported oEmbed endpoint.
  try {
    const { url } = await safeFetch(rawUrl, 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5', deadlineAt);
    return canonicalRedditPermalink(url.href) || url.href;
  } catch {
    return rawUrl;
  }
}

async function getOembed(platform, originalUrl, deadlineAt) {
  const endpoint = oembedEndpoint(platform, originalUrl);
  if (!endpoint) return null;
  try {
    const { response } = await safeFetch(endpoint, 'application/json', deadlineAt);
    if (!response.ok) {
      if (response.status >= 500 || response.status === 429) {
        throw metadataError('Le service public de métadonnées est temporairement indisponible.', upstreamStatusCode(response.status));
      }
      return null;
    }
    if (!/(application\/json|text\/json)/i.test(response.headers.get('content-type') || '')) return null;
    const text = await readLimitedText(response);
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object') return null;
    const description = platform === 'reddit' ? '' : extractOembedText(value.html || '');
    // Reddit peut omettre `title` alors que le titre réel est encore présent
    // dans le lien de la publication inclus dans le blockquote oEmbed.
    const redditTitle = platform === 'reddit' ? selectOembedTitle('reddit', value, originalUrl) : '';
    const declaredTitle = stripMarkup(value.title || '');
    // X/Twitter oEmbed expose parfois le texte du post dans `html`, sans champ `title`.
    const title = platform === 'reddit'
      ? redditTitle
      : (declaredTitle || (platform === 'x' ? description.slice(0, 180) : ''));
    return {
      title,
      description,
      author: stripMarkup(value.author_name || ''),
      siteName: stripMarkup(value.provider_name || ''),
      image: safeHttpUrl(typeof value.thumbnail_url === 'string' ? value.thumbnail_url : '', originalUrl),
      source: 'oembed',
    };
  } catch (error) {
    if (Number.isInteger(error?.statusCode) && error.statusCode >= 500) throw error;
    return null;
  }
}

async function getDiscoveredOembed(endpoint, pageUrl, deadlineAt) {
  try {
    const target = new URL(endpoint);
    const page = new URL(pageUrl);
    // Ne suivre que les endpoints JSON d'oEmbed annoncés sur la même origine.
    if (target.origin !== page.origin) return null;
    const { response } = await safeFetch(target.href, 'application/json', deadlineAt);
    if (!response.ok || !/(application\/json|text\/json)/i.test(response.headers.get('content-type') || '')) return null;
    const value = JSON.parse(await readLimitedText(response));
    if (!value || typeof value !== 'object') return null;
    return {
      title: stripMarkup(value.title || ''),
      description: stripMarkup(value.description || ''),
      author: stripMarkup(value.author_name || ''),
      siteName: stripMarkup(value.provider_name || ''),
      image: safeHttpUrl(value.thumbnail_url || ''),
    };
  } catch { return null; }
}

const SUPPORTED_OEMBED_PLATFORMS = new Set(['youtube', 'tiktok', 'reddit', 'x']);
async function extractPageMetadata(rawUrl, platform = 'web') {
  const deadlineAt = Date.now() + TOTAL_EXTRACTION_TIMEOUT_MS;
  if (platform !== 'web' && !SUPPORTED_OEMBED_PLATFORMS.has(platform)) {
    throw new Error('Aucun connecteur public de métadonnées n’est configuré pour cette plateforme. Tu peux saisir le titre manuellement.');
  }
  const resolvedPage = await assertPublicUrl(rawUrl, deadlineAt);
  const pageUrl = resolvedPage.url;
  let result;
  if (platform !== 'web') {
    // Pour Reddit, canonicaliser les URL de partage/anciens liens avant oEmbed :
    // l'endpoint officiel attend le permalien d'une publication ou d'un commentaire.
    const metadataUrl = platform === 'reddit' ? await resolveRedditPermalink(pageUrl.href, deadlineAt) : pageUrl.href;
    // Pour les réseaux sociaux, rester sur les endpoints d'intégration publics plutôt que scraper leurs pages.
    const oembed = await getOembed(platform, metadataUrl, deadlineAt);
    if (!oembed || (!oembed.title && !oembed.description && !oembed.author && !oembed.image)) {
      throw new Error('La plateforme ne renvoie pas de métadonnées publiques pour ce lien. Le titre peut être saisi manuellement.');
    }
    result = {
      title: oembed.title,
      description: oembed.description || '',
      siteName: oembed.siteName || pageUrl.hostname.replace(/^www\./, ''),
      author: oembed.author,
      image: safeHttpUrl(oembed.image),
      publishedAt: '',
      canonicalUrl: metadataUrl,
      source: 'oembed',
      extractedAt: Date.now(),
    };
  } else {
    // Pour les sites web classiques, lire uniquement les métadonnées publiques de la page HTML.
    const { response, url: finalUrl } = await safeFetch(pageUrl.href, undefined, deadlineAt);
    if (!response.ok) {
      throw metadataError(`Le site a répondu avec le statut ${response.status}.`, upstreamStatusCode(response.status));
    }
    const contentType = response.headers.get('content-type') || '';
    if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) throw new Error('Cette adresse ne renvoie pas une page HTML publique.');
    const page = parseHtmlMetadata(await readLimitedText(response), finalUrl.href);
    const discoveredEmbed = page.oembedUrl ? await getDiscoveredOembed(page.oembedUrl, finalUrl.href, deadlineAt) : null;
    result = {
      title: page.title || discoveredEmbed?.title || '',
      description: page.description || discoveredEmbed?.description || '',
      siteName: page.siteName || discoveredEmbed?.siteName || finalUrl.hostname.replace(/^www\./, ''),
      author: page.author || discoveredEmbed?.author || '',
      image: page.image || discoveredEmbed?.image || '',
      publishedAt: page.publishedAt,
      canonicalUrl: page.canonicalUrl || finalUrl.href,
      source: discoveredEmbed ? 'open-graph+oembed' : 'open-graph',
      extractedAt: Date.now(),
    };
    if (!result.title && !result.description && !result.author && !result.image) {
      throw new Error('Aucune métadonnée publique exploitable sur cette page.');
    }
  }

  // No persistent cache: the requested URL and returned metadata leave memory
  // after this request has been answered.
  return Object.fromEntries(Object.entries(result).filter(([, value]) => value !== '' && value != null));
}

module.exports = { extractPageMetadata, parseHtmlMetadata, isPublicAddress, isPrivateIPv4, isPrivateIPv6, assertPublicUrl, extractOembedText, extractRedditEmbedTitle, selectOembedTitle, canonicalRedditPermalink, upstreamStatusCode };
