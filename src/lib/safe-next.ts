/** Only same-site relative paths are allowed as post-login redirects (no open redirects). */
export function safeNext(value: unknown, fallback = "/projects"): string {
  if (typeof value !== "string" || value.length > 512) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  for (let i = 0; i < value.length; i++) if (value.charCodeAt(i) < 0x20) return fallback;
  return value;
}
