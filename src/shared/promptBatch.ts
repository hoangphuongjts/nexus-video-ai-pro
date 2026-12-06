export function parseBatchPrompts(text: string, mode: 'line' | 'block'): string[] {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const marker = /^[ \t]*===[ \t]*$/m;
  const separator = mode === 'line' ? '\n' : marker.test(normalized) ? marker : /\n[ \t]*\n/;
  return normalized.split(separator).map((prompt) => prompt.trim()).filter(Boolean);
}
