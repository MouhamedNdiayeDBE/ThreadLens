const HEX = Array.from({ length: 256 }, (_, value) => value.toString(16).padStart(2, '0'));

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => HEX[byte]).join('');
}

/**
 * Fixed-window D1 rate limiter. The UPSERT and RETURNING count are one
 * atomic SQLite statement; raw IPs and workspace identifiers are never stored.
 */
export async function consumeRateLimit(db, scope, identity, limit, windowMs, now = Date.now()) {
  if (!db || !Number.isSafeInteger(limit) || limit < 1 ||
      !Number.isSafeInteger(windowMs) || windowMs < 1) return false;

  const key = await sha256Hex(String(scope) + ':' + String(identity || 'unknown'));
  const windowStartedAt = Math.floor(now / windowMs) * windowMs;
  const expiresAt = windowStartedAt + windowMs * 2;

  try {
    // Opportunistically prune old buckets so a stream of unique addresses
    // cannot make the limiter table grow without bound.
    await db.prepare('DELETE FROM api_rate_limits WHERE expires_at_ms <= ?').bind(now).run();
    const row = await db.prepare(
      `INSERT INTO api_rate_limits (rate_key, window_started_at_ms, request_count, expires_at_ms)
       VALUES (?, ?, 1, ?)
       ON CONFLICT(rate_key) DO UPDATE SET
         window_started_at_ms = excluded.window_started_at_ms,
         request_count = CASE
           WHEN api_rate_limits.window_started_at_ms = excluded.window_started_at_ms
             THEN api_rate_limits.request_count + 1
           ELSE 1
         END,
         expires_at_ms = excluded.expires_at_ms
       RETURNING request_count`,
    ).bind(key, windowStartedAt, expiresAt).first();
    return Number.isSafeInteger(Number(row?.request_count)) && Number(row.request_count) <= limit;
  } catch {
    // A missing/unavailable limiter must not silently disable protection.
    return false;
  }
}
