import { describe, expect, it } from 'vitest';
import { deriveMetadata } from '../integrations/localUrl';
import {
  detectContentType,
  detectPlatform,
  extractYoutubeTimestamp,
  formatTimestamp,
  normalizeUrl,
  parseTimestamp,
  parseUserUrl,
  safeHref,
  timestampUrl,
} from './url';

describe('parseUserUrl', () => {
  it('accepte une URL https', () => {
    expect(parseUserUrl('https://example.com/a')).toEqual({ ok: true, url: 'https://example.com/a' });
  });

  it('ajoute https:// quand le schéma manque', () => {
    const r = parseUserUrl('example.com/article');
    expect(r).toEqual({ ok: true, url: 'https://example.com/article' });
  });

  it('refuse les schémas dangereux', () => {
    for (const bad of ['javascript:alert(1)', 'data:text/html,<script>1</script>', 'file:///etc/passwd', 'ftp://example.com/x', 'mailto:a@b.fr']) {
      expect(parseUserUrl(bad).ok, bad).toBe(false);
    }
  });

  it('refuse le vide, les adresses sans point et les identifiants intégrés', () => {
    expect(parseUserUrl('   ').ok).toBe(false);
    expect(parseUserUrl('https://localhost/x').ok).toBe(false);
    expect(parseUserUrl('https://user:pass@example.com/').ok).toBe(false);
  });

  it('refuse les adresses privées, réservées et locales', () => {
    for (const bad of [
      'http://127.0.0.1', 'http://10.0.0.2', 'http://192.168.1.2',
      'http://169.254.169.254/latest/meta-data/', 'http://192.0.2.10',
      'http://198.51.100.2', 'http://203.0.113.8', 'http://192.31.196.4',
      'http://192.52.193.4', 'http://192.175.48.4', 'http://[::1]',
      'http://[fc00::1]', 'http://[fe80::1]', 'http://intranet.local',
      'http://service.internal', 'http://localhost.',
    ]) {
      expect(parseUserUrl(bad).ok, bad).toBe(false);
    }
  });

  it('autorise une adresse publique et canonise les URL numériques', () => {
    expect(parseUserUrl('https://example.com/a').ok).toBe(true);
    expect(parseUserUrl('https://8.8.8.8/dns-query').ok).toBe(true);
    expect(parseUserUrl('http://2130706433/').ok).toBe(false);
  });

  it('n’autorise que le port standard correspondant au protocole', () => {
    expect(parseUserUrl('https://example.com:80/path').ok).toBe(false);
    expect(parseUserUrl('http://example.com:443/path').ok).toBe(false);
    expect(parseUserUrl('https://example.com:443/path').ok).toBe(true);
    expect(parseUserUrl('http://example.com:80/path').ok).toBe(true);
  });

  it('refuse les ports non standards avant tout appel de métadonnées', () => {
    expect(parseUserUrl('https://example.com:8080/article').ok).toBe(false);
    expect(parseUserUrl('http://example.com:3000/article').ok).toBe(false);
    expect(parseUserUrl('https://example.com:443/article').ok).toBe(true);
    expect(parseUserUrl('http://example.com:80/article').ok).toBe(true);
  });

  it('refuse une URL trop longue', () => {
    expect(parseUserUrl('https://example.com/' + 'a'.repeat(2100)).ok).toBe(false);
  });
});

describe('safeHref', () => {
  it('neutralise une URL non http(s)', () => {
    expect(safeHref('javascript:alert(1)')).toBe('#');
    expect(safeHref('https://example.com')).toBe('https://example.com');
  });
});

describe('detectPlatform / detectContentType', () => {
  const cases: [string, string, string][] = [
    ['https://www.reddit.com/r/java/comments/abc123/comment_apprendre/', 'reddit', 'post'],
    ['https://www.reddit.com/r/java/comments/abc123/titre/def456/', 'reddit', 'comment'],
    ['https://old.reddit.com/r/java/', 'reddit', 'community'],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube', 'video'],
    ['https://youtu.be/dQw4w9WgXcQ?t=30', 'youtube', 'video'],
    ['https://www.youtube.com/@chaine', 'youtube', 'channel'],
    ['https://twitter.com/user/status/123', 'x', 'post'],
    ['https://x.com/user', 'x', 'channel'],
    ['https://www.tiktok.com/@user/video/7300000000000000000', 'tiktok', 'video'],
    ['https://www.instagram.com/reel/Cabc/', 'instagram', 'reel'],
    ['https://www.instagram.com/p/Cabc/', 'instagram', 'post'],
    ['https://discord.com/channels/1/2/3', 'discord', 'message'],
    ['https://www.facebook.com/user/posts/1', 'facebook', 'post'],
    ['https://www.snapchat.com/add/user', 'snapchat', 'other'],
    ['https://blog.example.com/mon-article', 'web', 'article'],
  ];
  it.each(cases)('%s', (url, platform, type) => {
    expect(detectPlatform(url)).toBe(platform);
    expect(detectContentType(url)).toBe(type);
  });

  it("n'est pas trompé par un domaine qui ressemble", () => {
    expect(detectPlatform('https://notreddit.com/x')).toBe('web');
    expect(detectPlatform('https://reddit.com.evil.io/x')).toBe('web');
  });
});

describe('normalizeUrl (doublons)', () => {
  it('rapproche les formes YouTube', () => {
    const a = normalizeUrl('https://www.youtube.com/watch?v=abc&t=30s&feature=share');
    const b = normalizeUrl('https://youtu.be/abc');
    const c = normalizeUrl('https://m.youtube.com/shorts/abc');
    expect(a).toBe('youtube.com/watch?v=abc');
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it('ignore le slug et les paramètres sur Reddit', () => {
    expect(normalizeUrl('https://www.reddit.com/r/Java/comments/ABC123/un_titre/?utm_source=share')).toBe(
      normalizeUrl('https://old.reddit.com/r/java/comments/abc123/autre_titre'),
    );
  });

  it('distingue un commentaire de sa publication', () => {
    expect(normalizeUrl('https://www.reddit.com/r/java/comments/abc/t/xyz/')).not.toBe(normalizeUrl('https://www.reddit.com/r/java/comments/abc/t/'));
  });

  it('traite twitter.com et x.com comme identiques, sans paramètres de suivi', () => {
    expect(normalizeUrl('https://twitter.com/u/status/1?s=20&t=zzz')).toBe(normalizeUrl('https://x.com/u/status/1'));
  });

  it('retire les paramètres de suivi sur un site web, garde les autres', () => {
    expect(normalizeUrl('https://Example.com/a/?utm_source=x&id=3&fbclid=1#top')).toBe('example.com/a?id=3');
    expect(normalizeUrl('https://example.com/a?id=3')).not.toBe(normalizeUrl('https://example.com/a?id=4'));
  });
});

describe('timestamps', () => {
  it('lit t= et start= sur YouTube', () => {
    expect(extractYoutubeTimestamp('https://youtu.be/abc?t=90')).toBe(90);
    expect(extractYoutubeTimestamp('https://www.youtube.com/watch?v=abc&t=1m30s')).toBe(90);
    expect(extractYoutubeTimestamp('https://www.youtube.com/watch?v=abc&t=1h2m3s')).toBe(3723);
    expect(extractYoutubeTimestamp('https://www.youtube.com/watch?v=abc')).toBeNull();
    expect(extractYoutubeTimestamp('https://example.com/?t=90')).toBeNull();
  });

  it('formate et lit les timestamps', () => {
    expect(formatTimestamp(90)).toBe('1:30');
    expect(formatTimestamp(3723)).toBe('1:02:03');
    expect(parseTimestamp('1:30')).toBe(90);
    expect(parseTimestamp('1:02:03')).toBe(3723);
    expect(parseTimestamp('abc')).toBeNull();
    expect(parseTimestamp('1:75')).toBeNull();
  });

  it('construit un lien vers le bon moment, seulement pour YouTube', () => {
    expect(timestampUrl('https://www.youtube.com/watch?v=abc', '1:30')).toBe('https://www.youtube.com/watch?v=abc&t=90s');
    expect(timestampUrl('https://example.com/x', '1:30')).toBeNull();
    expect(timestampUrl('https://www.youtube.com/watch?v=abc', 'oups')).toBeNull();
  });
});

describe('deriveMetadata (sans réseau)', () => {
  it('déduit un titre lisible depuis un lien Reddit', () => {
    const m = deriveMetadata('https://www.reddit.com/r/java/comments/abc123/comment_apprendre_java_vite/');
    expect(m.title).toBe('Comment apprendre java vite');
    expect(m.platform).toBe('reddit');
  });

  it('déduit un titre depuis un article web', () => {
    expect(deriveMetadata('https://blog.example.com/posts/mon-super-article.html').title).toBe('Mon super article — blog.example.com');
  });

  it("retombe sur le nom d'hôte quand il n'y a rien à déduire", () => {
    expect(deriveMetadata('https://example.com/').title).toBe('example.com');
    expect(deriveMetadata('https://example.com/12345').title).toBe('example.com');
  });

  it('ne prétend pas connaître le vrai titre YouTube', () => {
    expect(deriveMetadata('https://www.youtube.com/watch?v=abc').title).toBe('Vidéo YouTube (abc)');
  });
});
