// Copyright © 2026 Insurely AB. All rights reserved.

/**
 * What a page calls itself, or null when it has no title of its own: a
 * WebView then reports the page's address as its title, or nothing.
 */
export function pageTitle(
  title: string | undefined,
  url: string | undefined
): string | null {
  const trimmed = (title ?? '').trim();
  if (trimmed === '' || trimmed === 'about:blank') return null;
  if (url !== undefined) {
    const whole = url.replace(/\/$/, '');
    const withoutScheme = whole.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
    const shown = trimmed.replace(/\/$/, '');
    if (shown === whole || shown === withoutScheme) return null;
  }
  return trimmed;
}

/** The host of an http(s) address, for a page with no title. */
export function hostOf(url: string | undefined): string {
  const match = /^https?:\/\/([^/?#]+)/i.exec(url ?? '');
  return match ? match[1]!.toLowerCase() : '';
}
