/**
 * Origin of an http(s) URL, lowercased, or null for anything else — including
 * `about:`, `blob:`, `data:` and app schemes, none of which have an origin a
 * navigation decision can be made from.
 */
export function originOf(url: string): string | null {
  const match = /^(https?):\/\/([^/?#]+)/i.exec(url);
  if (!match) return null;
  const scheme = match[1]!.toLowerCase();
  let host = match[2]!.toLowerCase();
  // Android reports a sender's origin without the scheme's default port, so
  // `https://host:443` in the environment URL must still equal `https://host`.
  const defaultPort = scheme === 'https' ? ':443' : ':80';
  if (host.endsWith(defaultPort)) host = host.slice(0, -defaultPort.length);
  return `${scheme}://${host}`;
}
