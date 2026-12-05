const TONES: Record<string, string> = { s: '\u0301', f: '\u0300', r: '\u0309', x: '\u0303', j: '\u0323' };
const TONE_MARK = /[\u0300\u0301\u0303\u0309\u0323]/g;
const SHAPE_MARK = /[\u0302\u0306\u031b]/g;
const VOWEL = /^[aeiouy]/i;

export function applyTelexKey(value: string, caret: number, key: string): { value: string; caret: number } | undefined {
  const lower = key.toLowerCase();
  const match = value.slice(0, caret).match(/[a-zà-ỹđ]+$/iu);
  if (!match) return;
  const word = match[0];
  let letters = Array.from(word);
  const bare = (letter: string) => letter.normalize('NFD').replace(TONE_MARK, '');
  const base = (letter: string) => bare(letter).replace(SHAPE_MARK, '').toLowerCase();
  const tone = letters.map((letter) => letter.normalize('NFD').match(TONE_MARK)?.[0]).find(Boolean);
  const vowels = () => letters.flatMap((letter, i) => VOWEL.test(base(letter)) ? [i] : []);
  const withoutTone = () => { letters = letters.map((letter) => bare(letter)); };
  const retone = (mark?: string) => {
    withoutTone();
    if (!mark) return;
    const positions = vowels();
    if (positions.length > 1 && /^(qu|gi)/i.test(letters.map(base).join(''))) positions.shift();
    const shaped = positions.find((i) => /[êơ]/i.test(letters[i].normalize('NFC')))
      ?? positions.find((i) => bare(letters[i]).length > 1);
    const start = positions[0];
    const last = positions[positions.length - 1];
    if (start === undefined) return;
    const target = shaped ?? (positions.length > 2 ? positions[1] : last < letters.length - 1 ? last : start);
    letters[target] += mark;
  };

  const lastLetter = letters[letters.length - 1];
  if (lower === 'd' && /^(d|đ)$/i.test(word)) {
    letters = lastLetter.toLowerCase() === 'đ'
      ? [lastLetter === 'Đ' ? 'D' : 'd', key]
      : [lastLetter === 'D' ? 'Đ' : 'đ'];
  } else if (['a', 'e', 'o'].includes(lower) && base(lastLetter) === lower) {
    const shaped = bare(lastLetter).length > 1;
    letters[letters.length - 1] = lastLetter.normalize('NFD')[0];
    if (shaped) letters.push(key);
    else letters[letters.length - 1] += '\u0302';
    retone(tone);
  } else if (lower === 'w') {
    const positions = vowels();
    let index = [...positions].reverse().find((i) => /^[aou]$/i.test(base(letters[i])));
    if (index !== undefined && base(letters[index]) === 'a' &&
        base(letters[index - 1] || '') === 'u' && base(letters[index - 2] || '') !== 'q') {
      index--;
    }
    if (index === undefined) return;
    const letter = bare(letters[index]);
    const shaped = letter.length > 1;
    letters[index] = letter[0] + (shaped ? '' : base(letter) === 'a' ? '\u0306' : '\u031b');
    if (!shaped && base(letter) === 'o' && index > 0 && base(letters[index - 1]) === 'u' && base(letters[index - 2] || '') !== 'q') {
      letters[index - 1] = bare(letters[index - 1])[0] + '\u031b';
    }
    if (shaped) letters.push(key);
    retone(tone);
  } else if (Object.hasOwn(TONES, lower) && vowels().length) {
    retone(tone === TONES[lower] ? undefined : TONES[lower]);
    if (tone === TONES[lower]) letters.push(key);
  } else if (lower === 'z' && (tone || letters.some((letter) => bare(letter).length > 1 || /^[đĐ]$/.test(letter)))) {
    letters = letters.map((letter) => bare(letter).replace(SHAPE_MARK, '').replace('đ', 'd').replace('Đ', 'D'));
  } else if (tone && /^[a-z]$/i.test(key)) {
    letters.push(key);
    retone(tone);
  } else {
    return;
  }

  const next = letters.join('').normalize('NFC');
  return { value: value.slice(0, caret - word.length) + next + value.slice(caret), caret: caret - word.length + next.length };
}
