export function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  try {
    const decoded = decodeURIComponent(raw);
    if (decoded.includes("\\") || /[\u0000-\u001f\u007f]/.test(decoded))
      return "/";
  } catch {
    return "/";
  }
  return raw;
}
export function guardRoute(path: string, signedIn: boolean): string | null {
  const pathname = path.split("?")[0];
  return !signedIn && !["/signin", "/register"].includes(pathname)
    ? `/signin?next=${encodeURIComponent(safeNext(path))}`
    : null;
}
