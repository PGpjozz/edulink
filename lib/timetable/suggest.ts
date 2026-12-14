/** Rough weight of a subject in the week, from its name. */
function weightOf(name: string): number {
    const n = name.toLowerCase();
    if (/math/.test(n)) return 1.5;
    if (/english|home language|first additional|isizulu|isixhosa|sesotho|setswana|sepedi|xitsonga|tshivenda|siswati|isindebele|afrikaans|language/.test(n)) return 1.3;
    if (/life orientation|\blo\b|physical|\bpe\b|art|music|drama|creative|guidance|library|assembly/.test(n)) return 0.7;
    return 1;
}

/**
 * Suggest lessons per week for each subject in a class so the week is filled:
 * Maths and languages get a little more time, Life Orientation and the arts a little less.
 * Every subject gets at least one lesson when there is room.
 */
export function suggestPeriodsPerWeek(subjectNames: string[], periodsInWeek: number): number[] {
    const n = subjectNames.length;
    if (n === 0 || periodsInWeek <= 0) return subjectNames.map(() => 0);

    const weights = subjectNames.map(weightOf);
    const total = weights.reduce((a, b) => a + b, 0);
    const exact = weights.map((w) => (w / total) * periodsInWeek);
    const out = exact.map((x) => Math.max(periodsInWeek >= n ? 1 : 0, Math.floor(x)));

    // Hand out what is left to the largest remainders, then trim if the minimum of 1 overshot.
    let left = periodsInWeek - out.reduce((a, b) => a + b, 0);
    const order = exact.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r);
    for (let k = 0; left > 0; k = (k + 1) % n, left--) out[order[k].i]++;
    for (let k = n - 1; left < 0; k = (k - 1 + n) % n) {
        const i = order[k].i;
        if (out[i] > 1) {
            out[i]--;
            left++;
        }
    }
    return out;
}
