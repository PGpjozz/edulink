const SYLLABLES = ['ba', 'ke', 'li', 'mo', 'nu', 'pa', 'ri', 'so', 'ta', 'vu', 'zi', 'lo', 'me', 'da', 'ku', 'ne'];

function pick(values: Uint32Array, i: number, n: number) {
    return values[i] % n;
}

/**
 * A first-login password that is easy to read out or write on a slip, e.g. "kamo-lisu-4827".
 * Long enough for the production password rule; users are asked to change it on first sign-in.
 */
export function generateFriendlyPassword(): string {
    const values = new Uint32Array(9);
    crypto.getRandomValues(values);
    const word = (offset: number) =>
        SYLLABLES[pick(values, offset, SYLLABLES.length)] + SYLLABLES[pick(values, offset + 1, SYLLABLES.length)];
    const digits = Array.from({ length: 4 }, (_, i) => pick(values, 5 + i, 10)).join('');
    return `${word(0)}-${word(2)}-${digits}`;
}
