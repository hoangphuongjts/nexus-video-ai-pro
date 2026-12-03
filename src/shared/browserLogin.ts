export const AI_BROWSER_LOGIN_LINKS = {
  google: 'https://accounts.google.com/',
  gemini: 'https://gemini.google.com/',
  openai: 'https://chatgpt.com/auth/login',
  openaiKeys: 'https://platform.openai.com/api-keys',
  googleCloud: 'https://console.cloud.google.com/auth/clients'
} as const;

export function browserLoginUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 4096) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
