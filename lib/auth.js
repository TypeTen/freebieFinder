/**
 * 23.zone accounts (see docs/auth-for-subdomain-apps.md in the TypeTen/23 repo).
 *
 * This app has no auth library or auth tables. It forwards the browser's cookie
 * header to 23.zone's get-session endpoint and trusts whatever user that returns.
 */

export function authBaseUrl() {
  return (process.env.AUTH_BASE_URL || 'https://23.zone').replace(/\/+$/, '');
}

/**
 * The logged-in 23.zone user for this request, or null when nobody is logged in.
 * Throws if 23.zone can't be reached, so callers can tell "logged out" from "unknown".
 */
export async function getUser(request) {
  const cookie = request.headers.get('cookie');
  if (!cookie) return null;
  const res = await fetch(`${authBaseUrl()}/api/auth/get-session`, {
    headers: { cookie },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`get-session failed: ${res.status}`);
  const data = await res.json();
  return data?.user ?? null;
}
