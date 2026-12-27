// Turns a bank description into the key used to group payments and to remember categories.
//
// Card payments often arrive as "SHOP NAME TOWN CC", with the town cut short ("CORNER CAFE SPRIN US",
// "CORNER CAFE RIVER US"), so the town and country are dropped: one shop, one key.
//
// Some banks also send descriptions with letters swapped for look-alikes from another alphabet.
// Those swaps are bank-specific, so they are not listed here: each account stores its own
// (see bank_settings) and they are undone only inside words that also hold Latin letters or digits.

export type LetterSwaps = Record<string, string>

/** Reads swaps written as "Ж=x Я=r": one character, an equals sign, what it stands for. */
export function parseSwaps(text: string): LetterSwaps {
  const swaps: LetterSwaps = {}
  for (const pair of text.split(/[\s,]+/).filter(Boolean)) {
    const m = /^(.)=([A-Za-z0-9]{1,3})$/u.exec(pair)
    if (!m) throw new Error(`"${pair}" is not a swap. Write each one as a character, =, and the letters it stands for.`)
    swaps[m[1]] = m[2]
  }
  return swaps
}

export function foldSwaps(text: string, swaps: LetterSwaps) {
  if (!Object.keys(swaps).length) return text
  return text.split(' ').map((word) => (
    /[A-Za-z0-9]/.test(word) ? Array.from(word, (ch) => swaps[ch] ?? ch).join('') : word
  )).join(' ')
}

export function payeeKey(label: string, swaps: LetterSwaps = {}) {
  let s = foldSwaps(label.replace(/\s+/g, ' ').trim(), swaps)
  const card = /^(.*\S) \S{1,5} [A-Z]{2}$/.exec(s)
  if (card) s = card[1]
  s = s.toUpperCase()
  if (s.startsWith('PAYPAL *')) return 'PAYPAL'
  return s.slice(0, 255)
}
