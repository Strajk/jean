/** Public colleague transcript URL: /share/<token> */
export function parsePublicShareToken(
  pathname: string = window.location.pathname
): string | null {
  const match = pathname.match(/^\/share\/([A-Za-z0-9_-]{16,128})\/?$/)
  return match?.[1] ?? null
}
