/**
 * Keeps names out of what the AI chat sends to Claude: each name becomes a code such as Learner_1, and the
 * codes in the answer are turned back into names here, on our server. No database code, so it can be tested.
 */

export type NamedPerson = {
    firstName: string;
    lastName: string;
    /** Null for parents and staff, whose names are hidden but can't be looked up. */
    learnerId: string | null;
    /** Whether the person asking may see this learner's records. */
    visible: boolean;
};

/** Names that are also everyday words or famous people. On their own they are left alone; with a surname they are hidden. */
const EVERYDAY = new Set(
    `able advice amen angel april art august autumn baker beauty bell best beauty biko black blessing blue bright brown bush case chance charity charm clever comfort cook
    courage curie dark darwin day dean delight dream earth einstein england faith favour favourite field first fish forget fortunate fortune france gift given glory good goodness
    goodwill grace grant green hall happiness happy harmony heart heaven help hill hope hunter innocent january jewel joy june july justice king knowledge kruger last lesson lily little
    long love loveness loyal lucky luther major mandela mark marks marvellous may mercy miracle money moon more newton north nice nobody page paris pass past patience peace pearl penny perfect
    poppy power praise prayer precious present pretty price prince princess progress promise prosper proud prudence purity pythagoras queen read reason rejoice remember report result rice rich
    robin rose ruby sand savage season sharp short silver simple small smart smuts south spring star stone strong success summer sun sunday sunshine surprise swazi talent talented teacher
    temple test thank thankful thanks trust truth unity venda victor victory virtue water welcome west white will win winner winter wisdom wise wonder wonderful wood work xhosa young zulu shaka learner parent school class`
        .split(/\s+/)
);
const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'prof', 'mnr', 'mev', 'juffrou', 'meneer', 'mevrou', 'ma\'am', 'sir']);
const WORD = /\p{L}+(?:['’-]\p{L}+)*/gu;
const MAX_NAME_WORDS = 6;

const normalise = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/’/g, "'").toLowerCase();
const wordsOf = (s: string) => normalise(s).match(WORD) ?? [];
const withoutPossessive = (word: string) => word.replace(/['’]s$/i, '');

type Entry = { label: string; learnerIds: string[] };

export class NameCodes {
    /** Every way to write a name, with the people it can mean. */
    private readonly byName = new Map<string, NamedPerson[]>();
    private readonly learners = new Map<string, NamedPerson>();
    private readonly entries = new Map<string, Entry>();
    private readonly codeOfLearner = new Map<string, string>();
    private readonly codeOfTyped = new Map<string, string>();

    constructor(people: NamedPerson[]) {
        for (const p of people) {
            const first = wordsOf(p.firstName);
            const last = wordsOf(p.lastName);
            const full = [first, ...first.map((f) => [f])].flatMap((f) => [[...f, ...last], [...last, ...f]]);
            // A first name or surname on its own is only looked for among learners.
            const alone = p.learnerId ? [first, last, ...first.map((f) => [f])] : [];
            const keys = new Set([
                ...(first.length && last.length ? full : []).map((k) => k.join(' ')),
                ...alone.map((k) => k.join(' ')).filter((k) => k.length > 2 && !EVERYDAY.has(k)),
            ]);
            for (const key of keys) {
                const same = this.byName.get(key);
                if (same) same.push(p);
                else this.byName.set(key, [p]);
            }
            if (p.learnerId) this.learners.set(p.learnerId, p);
        }
    }

    private add(entry: Entry): string {
        const code = `Learner_${this.entries.size + 1}`;
        this.entries.set(code, entry);
        return code;
    }

    /** The code for a learner found in the records. Its answer shows the full name. */
    learner(learnerId: string): string {
        const p = this.learners.get(learnerId);
        const label = p ? `${p.firstName} ${p.lastName}`.trim() : 'a learner';
        const known = this.codeOfLearner.get(learnerId);
        if (known) {
            this.entries.get(known)!.label = label;
            return known;
        }
        const code = this.add({ label, learnerIds: [learnerId] });
        this.codeOfLearner.set(learnerId, code);
        return code;
    }

    /** The code for a name someone typed. It stays as they typed it unless the learner is looked up. */
    private typed(key: string, label: string, people: NamedPerson[]): string {
        const ids = [...new Set(people.filter((p) => p.learnerId && p.visible).map((p) => p.learnerId!))];
        const known = ids.length === 1 ? this.codeOfLearner.get(ids[0]) : this.codeOfTyped.get(key);
        if (known) return known;
        const code = this.add({ label, learnerIds: ids });
        if (ids.length === 1) this.codeOfLearner.set(ids[0], code);
        else this.codeOfTyped.set(key, code);
        return code;
    }

    /** Learners a code can mean, out of those the person may see. Several when a typed name is shared. */
    learnersFor(code: string): string[] {
        return this.entries.get(code.trim())?.learnerIds ?? [];
    }

    /** Swaps names for codes, and takes out ID numbers, phone numbers and email addresses. */
    hide(text: string): string {
        const safe = text
            .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email removed]')
            .replace(/(?<!\d)\d{6}[ -]?\d{4}[ -]?\d{3}(?!\d)/g, '[ID number removed]')
            .replace(/(?<!\d)(?:\+?27|0)[ -]?\d{2}[ -]?\d{3}[ -]?\d{4}(?!\d)/g, '[phone number removed]');
        const words = [...safe.matchAll(WORD)].map((m) => ({ text: m[0], start: m.index, end: m.index + m[0].length }));
        const nextTo = (i: number) => /^[\s,.]{1,3}$/.test(safe.slice(words[i].end, words[i + 1].start));

        let out = '';
        let done = 0;
        for (let i = 0; i < words.length; i++) {
            let longest = 1;
            while (longest < MAX_NAME_WORDS && i + longest < words.length && nextTo(i + longest - 1)) longest++;

            const afterTitle = i > 0 && TITLES.has(normalise(words[i - 1].text)) && nextTo(i - 1);
            let found: { count: number; key: string; people: NamedPerson[] } | null = null;
            for (let count = longest; count > 0 && !found; count--) {
                const run = words.slice(i, i + count).map((w) => w.text);
                const key = normalise([...run.slice(0, -1), withoutPossessive(run[count - 1])].join(' '));
                const people = this.byName.get(key);
                if (people) found = { count, key, people };
            }
            // "Mrs Dlamini" is never a learner, even when learners share the surname.
            if (afterTitle && (found || /^\p{Lu}/u.test(words[i].text))) {
                found = { count: found?.count ?? 1, key: `title ${normalise(withoutPossessive(words[i].text))}`, people: [] };
            }
            if (!found) continue;

            const last = words[i + found.count - 1];
            const end = last.start + withoutPossessive(last.text).length;
            out += safe.slice(done, words[i].start) + this.typed(found.key, safe.slice(words[i].start, end), found.people);
            done = end;
            i += found.count - 1;
        }
        return out + safe.slice(done);
    }

    /** Puts the names back into an answer. */
    restore(text: string): string {
        return text.replace(/\bLearner_\d+/g, (code) => this.entries.get(code)?.label ?? 'a learner');
    }
}
