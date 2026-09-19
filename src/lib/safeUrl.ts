/**
 * Só deixa passar links http/https. Evita que um valor vindo de fonte
 * externa ou do banco (ex: "javascript:...") vire um link executável.
 */
export function safeUrl(url: unknown): string | undefined {
  if (typeof url !== 'string' || !url.trim()) return undefined;
  try {
    const u = new URL(url.trim(), window.location.origin);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}
