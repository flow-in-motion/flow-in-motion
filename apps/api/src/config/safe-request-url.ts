/** Avoid logging bearer credentials embedded in invitation URLs or query strings. */
export function safeRequestUrl(url?: string): string | undefined {
  if (!url) return url;
  const path = url.split(/[?#]/, 1)[0] ?? '';
  return path.replace(/(\/invitations\/)[^/]+/gi, '$1[Redacted]');
}
