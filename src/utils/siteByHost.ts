/**
 * Which built frontend the production server serves for a request, chosen by
 * the `Host` header (nginx must forward it: `proxy_set_header Host $host`).
 *
 * - `admin`   — admin SPA (`admin/dist`) on the ADMIN_BASE_URL host;
 * - `landing` — static landing (`landing/dist`) on the LANDING_BASE_URL host,
 *               only when that variable is set;
 * - `app`     — player SPA (`app/dist`) on every other host (PUBLIC_BASE_URL).
 */
export type SiteKind = 'admin' | 'landing' | 'app';

export interface SiteHosts {
  adminHost: string;
  landingHost?: string | undefined;
}

export function pickSiteByHost(
  host: string | undefined,
  { adminHost, landingHost }: SiteHosts,
): SiteKind {
  const h = host?.toLowerCase();
  if (h === adminHost.toLowerCase()) return 'admin';
  if (landingHost && h === landingHost.toLowerCase()) return 'landing';
  return 'app';
}

/**
 * The landing is built with `trailingSlash: 'always'`, so its canonical URLs end
 * in `/`. Returns the slash-terminated path a page URL without it should be
 * 301-redirected to, or null when no redirect is needed (already ends in `/`, or
 * the last segment has an extension — a file such as `/robots.txt`).
 */
export function landingSlashRedirect(path: string): string | null {
  if (path.endsWith('/')) return null;
  const lastSegment = path.slice(path.lastIndexOf('/') + 1);
  if (lastSegment.includes('.')) return null;
  return `${path}/`;
}
