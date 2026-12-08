/**
 * Cross-origin support for the split deployment.
 *
 * The site is served from two different origins:
 *   - Frontend : Vercel        (https://www.adelana.art)
 *   - Backend  : Railway       (the Express server, api/collector/chat.ts)
 *
 * Because the browser now talks to a different origin for the concierge
 * endpoint, the backend has to answer the CORS preflight and return an
 * `Access-Control-Allow-Origin` header. These helpers live outside the root
 * `api/` directory on purpose: Vercel turns every file under `api/` into a
 * serverless function, so a shared module placed there would be published as
 * a stray route.
 *
 * The same module is used by the Vercel function and by the Express server
 * on Railway, which keeps the CORS rules in exactly one place regardless of
 * which host is serving the endpoint.
 *
 * Origin allowlist
 * ----------------
 * `CORS_ALLOWED_ORIGINS` is a comma-separated list of allowed origins:
 *
 *   https://www.adelana.art          exact match
 *   https://adelana-art.vercel.app   exact match
 *   *.jxeers-projects.vercel.app     any subdomain of the team's Vercel scope —
 *                                    use this so Vercel preview deployments
 *                                    (which get a unique URL per branch) keep
 *                                    working. Scoping the wildcard to the team
 *                                    rather than a bare `*.vercel.app` matters:
 *                                    every accepted request costs a Gemini
 *                                    call, so the allowlist is what stops
 *                                    other people's sites from spending the
 *                                    studio's quota.
 *
 * The default is DENY. Cross-origin requests from an origin that is not on
 * the list are answered without an `Access-Control-Allow-Origin` header,
 * which is what makes the browser block them. The request itself is still
 * executed — CORS is a browser-side control, not an authorisation check.
 */

/** Header set on every response that depends on the request Origin. */
const VARY_HEADER = "Origin";

/**
 * Normalise an origin for comparison: lowercase scheme/host, no trailing
 * slash, no default port. Returns null when the value cannot be parsed.
 */
function normalizeOrigin(origin: string): { origin: string; hostname: string } | null {
  try {
    const url = new URL(origin);
    // `url.origin` already lowercases the scheme and host and drops the
    // default port, and carries no path, query or fragment.
    return { origin: url.origin, hostname: url.hostname };
  } catch {
    return null;
  }
}

/**
 * Read the configured allowlist. Returns an empty array when the variable is
 * unset, which means "deny every cross-origin request".
 */
export function getAllowedOrigins(): string[] {
  const raw = process.env.CORS_ALLOWED_ORIGINS;
  if (!raw || !raw.trim()) return [];

  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/**
 * Decide whether a request Origin may read the response.
 *
 * An entry beginning with `*.` is treated as a suffix wildcard and matched
 * against the hostname only, so `*.vercel.app` matches
 * `https://adelana-art-abc123.vercel.app` but not `https://vercel.app` and
 * not `https://notvercel.app`.
 */
export function isOriginAllowed(origin: string): boolean {
  const allowed = getAllowedOrigins();
  if (allowed.length === 0) return false;

  const parsed = normalizeOrigin(origin);
  if (!parsed) return false;

  return allowed.some((entry) => {
    if (entry.startsWith("*.")) {
      const suffix = entry.slice(2).toLowerCase();
      if (!suffix) return false;
      return parsed.hostname === suffix || parsed.hostname.endsWith(`.${suffix}`);
    }
    const normalizedEntry = normalizeOrigin(entry);
    if (!normalizedEntry) return false;
    return normalizedEntry.origin === parsed.origin;
  });
}

export interface CorsDecision {
  /** True when the request may proceed (including same-origin requests). */
  allowed: boolean;
  /** The request Origin, when one was sent. */
  origin?: string;
  /** True when the request carried a cross-origin Origin header at all. */
  isCrossOrigin: boolean;
}

/**
 * Apply the CORS response headers for a request.
 *
 * Returns a decision describing whether the Origin is on the allowlist. The
 * caller uses this to answer a preflight with 204 (allowed) or 403
 * (rejected), while a non-preflight request is simply left without the
 * allow header so the browser enforces the policy.
 */
export function applyCorsHeaders(
  req: { headers?: Record<string, string | string[] | undefined> },
  res: { setHeader(name: string, value: string): void }
): CorsDecision {
  // The response depends on the Origin header, so caches must not serve one
  // origin's response to another. `Vary` is set unconditionally.
  res.setHeader("Vary", VARY_HEADER);

  const rawOrigin = req.headers?.origin;
  const origin = Array.isArray(rawOrigin) ? rawOrigin[0] : rawOrigin;

  // No Origin header means a same-origin request or a non-browser client
  // (curl, server-to-server). Neither needs CORS headers.
  if (!origin) {
    return { allowed: true, isCrossOrigin: false };
  }

  if (!isOriginAllowed(origin)) {
    return { allowed: false, origin, isCrossOrigin: true };
  }

  // Echo the specific origin back rather than `*`, which keeps the door open
  // for credentialed requests if the site ever adds a session.
  res.setHeader("Access-Control-Allow-Origin", origin);
  return { allowed: true, origin, isCrossOrigin: true };
}

/**
 * Answer a CORS preflight (OPTIONS) request.
 *
 * Returns true when the response was handled here and the caller should stop.
 */
export function handlePreflight(
  req: { method?: string; headers?: Record<string, string | string[] | undefined> },
  res: {
    setHeader(name: string, value: string): void;
    statusCode: number;
    end(): void;
  }
): boolean {
  if (req.method !== "OPTIONS") return false;

  const decision = applyCorsHeaders(req, res);

  if (!decision.allowed) {
    // The browser would block this anyway; answering 403 makes the rejection
    // explicit in the network tab instead of a confusing timeout.
    res.statusCode = 403;
    res.end();
    return true;
  }

  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Max-Age", "86400");
  res.statusCode = 204;
  res.end();
  return true;
}

/**
 * Log the active allowlist at startup. Runs once when the server boots so a
 * misconfigured deployment is obvious in the logs rather than showing up as
 * an unexplained CORS failure in the browser.
 */
export function logCorsConfiguration(): void {
  const allowed = getAllowedOrigins();
  if (allowed.length === 0) {
    console.warn(
      "[cors] CORS_ALLOWED_ORIGINS is not set — cross-origin requests are denied. " +
        "Set it on the backend host, e.g. CORS_ALLOWED_ORIGINS=https://www.adelana.art,*.vercel.app"
    );
    return;
  }
  console.log(`[cors] allowed origins: ${allowed.join(", ")}`);
}
