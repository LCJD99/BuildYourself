export function validPaymentOrigin(baseUrl: string | undefined, origin: string | null, mode: string | undefined, allowLocalHttp: boolean): boolean {
  if (!baseUrl || origin !== baseUrl) return false;
  try {
    const url = new URL(baseUrl);
    if (url.origin !== baseUrl || !['http:', 'https:'].includes(url.protocol)) return false;
    if (mode !== 'production' || url.protocol === 'https:') return true;
    return allowLocalHttp && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}
