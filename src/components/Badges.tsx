import { CONTENT_TYPE_LABELS, PLATFORM_LABELS, type ContentType, type Platform } from '../models';

const PLATFORM_ASSETS: Record<Platform, string> = {
  reddit: '/assets/platform-reddit.svg',
  discord: '/assets/platform-discord.svg',
  youtube: '/assets/platform-youtube.svg',
  x: '/assets/platform-x.svg',
  facebook: '/assets/platform-facebook.svg',
  instagram: '/assets/platform-instagram.svg',
  tiktok: '/assets/platform-tiktok.svg',
  snapchat: '/assets/platform-snapchat.svg',
  web: '/assets/platform-web.svg',
};

/** Logo de plateforme local et cohérent avec les vignettes de la bibliothèque. */
export function PlatformIcon({ platform }: { platform: Platform }) {
  return (
    <span className="pf-icon" data-platform={platform} role="img" aria-label={PLATFORM_LABELS[platform]} title={PLATFORM_LABELS[platform]}>
      <img src={PLATFORM_ASSETS[platform]} alt="" />
    </span>
  );
}

export function PlatformBadge({ platform }: { platform: Platform }) {
  return (
    <span className="badge platform" data-platform={platform}>
      {PLATFORM_LABELS[platform]}
    </span>
  );
}

export function TypeBadge({ type }: { type: ContentType }) {
  return <span className="badge">{CONTENT_TYPE_LABELS[type]}</span>;
}
