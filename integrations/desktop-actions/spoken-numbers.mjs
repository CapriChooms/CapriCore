// SPDX-License-Identifier: GPL-3.0-only

// ASR interleaves digits with spoken cardinals even within one sentence.
// Keep ambiguous sequences separate so the enclosing grammar can reject
// them. Never concatenate successive numbers or convert a word fragment.
function vocabulary(small, tens, hundreds) {
  const values = new Map(small.split(' ').map((word, i) => [word, i]));
  tens.split(' ').forEach((word, i) => values.set(word, (i + 2) * 10));
  hundreds?.split(' ').forEach((word, i) => values.set(word, (i + 1) * 100));
  return values;
}
const english = vocabulary(
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen',
  'twenty thirty forty fifty sixty seventy eighty ninety',
);
const russian = vocabulary(
  'ноль один два три четыре пять шесть семь восемь девять десять одиннадцать двенадцать тринадцать четырнадцать пятнадцать шестнадцать семнадцать восемнадцать девятнадцать',
  'двадцать тридцать сорок пятьдесят шестьдесят семьдесят восемьдесят девяносто',
  'сто двести триста четыреста пятьсот шестьсот семьсот восемьсот девятьсот',
);
russian.set('одна', 1);
russian.set('две', 2);
// Comparisons and prepositions take the genitive in Russian.
for (const [word, value] of vocabulary(
  'нуля одного двух трёх четырёх пяти шести семи восьми девяти десяти одиннадцати двенадцати тринадцати четырнадцати пятнадцати шестнадцати семнадцати восемнадцати девятнадцати',
  'двадцати тридцати сорока пятидесяти шестидесяти семидесяти восьмидесяти девяноста',
  'ста двухсот трёхсот четырёхсот пятисот шестисот семисот восьмисот девятисот',
)) {
  russian.set(word, value);
  russian.set(word.replaceAll('ё', 'е'), value);
}

export function normalizeCardinals(text) {
  const words = text.split(/(\p{L}+)/u);
  const word = (i) => words[i]?.toLowerCase();
  const space = (i) => /^\s+$/u.test(words[i]);
  for (let i = 1; i < words.length; i += 2) {
    const map = english.has(word(i)) ? english : russian;
    let value = map.get(word(i));
    if (value === undefined) continue;
    const start = i;
    if (map === english && value >= 1 && value <= 9 && space(i + 1) && word(i + 2) === 'hundred') {
      value *= 100;
      i += 2;
    }
    if (value >= 100 && space(i + 1)) {
      const next = i + (map === english && word(i + 2) === 'and' && space(i + 3) ? 4 : 2);
      const n = map.get(word(next));
      if (n > 0 && n < 100) {
        value += n;
        i = next;
      }
    }
    if (
      value % 100 >= 20 &&
      value % 10 === 0 &&
      (space(i + 1) || (map === english && words[i + 1] === '-'))
    ) {
      const n = map.get(word(i + 2));
      if (n > 0 && n < 10) {
        value += n;
        i += 2;
      }
    }
    // A word in an identifier or immediately adjacent to digits isn't
    // an independent operand.
    if (/[\p{N}_]$/u.test(words[start - 1]) || /^[\p{N}_]/u.test(words[i + 1])) continue;
    words.fill('', start, i);
    words[i] = String(value);
  }
  return words.join('');
}
