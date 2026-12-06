import { describe, expect, it } from 'vitest';

import { landingSlashRedirect, pickSiteByHost } from '@/utils/siteByHost.js';

describe('pickSiteByHost', () => {
  const hosts = { adminHost: 'admin.example.com', landingHost: 'example.com' };

  it('serves the admin SPA on the admin host', () => {
    expect(pickSiteByHost('admin.example.com', hosts)).toBe('admin');
  });

  it('serves the landing on the landing host', () => {
    expect(pickSiteByHost('example.com', hosts)).toBe('landing');
  });

  it('serves the player SPA on any other host', () => {
    expect(pickSiteByHost('app.example.com', hosts)).toBe('app');
    expect(pickSiteByHost(undefined, hosts)).toBe('app');
  });

  it('compares hosts case-insensitively', () => {
    expect(pickSiteByHost('Example.COM', hosts)).toBe('landing');
    expect(pickSiteByHost('ADMIN.example.com', hosts)).toBe('admin');
  });

  it('never picks the landing when LANDING_BASE_URL is unset', () => {
    expect(
      pickSiteByHost('example.com', { adminHost: 'admin.example.com' }),
    ).toBe('app');
    expect(
      pickSiteByHost('', {
        adminHost: 'admin.example.com',
        landingHost: undefined,
      }),
    ).toBe('app');
  });

  it('keeps the port as part of the host', () => {
    const local = {
      adminHost: 'localhost:3000',
      landingHost: 'landing.localhost:3000',
    };
    expect(pickSiteByHost('landing.localhost:3000', local)).toBe('landing');
    expect(pickSiteByHost('landing.localhost', local)).toBe('app');
  });
});

describe('landingSlashRedirect', () => {
  it('adds a trailing slash to page paths', () => {
    expect(landingSlashRedirect('/igrokam')).toBe('/igrokam/');
    expect(landingSlashRedirect('/a/b')).toBe('/a/b/');
  });

  it('leaves slash-terminated paths alone', () => {
    expect(landingSlashRedirect('/')).toBeNull();
    expect(landingSlashRedirect('/igrokam/')).toBeNull();
  });

  it('leaves file paths alone', () => {
    expect(landingSlashRedirect('/robots.txt')).toBeNull();
    expect(landingSlashRedirect('/_astro/BaseLayout.abc123.css')).toBeNull();
    expect(landingSlashRedirect('/sitemap-index.xml')).toBeNull();
  });
});
