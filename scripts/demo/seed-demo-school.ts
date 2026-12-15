/**
 * Seeds "Ridgeview Secondary School": a complete demo school with seven school years
 * (2020-2026) of classes, learners, parents, marks, attendance, fees, behaviour,
 * homework, report comments and more, for showing BrightCampus to schools.
 *
 *   npx tsx scripts/demo/seed-demo-school.ts --dry     work everything out, write nothing
 *   npx tsx scripts/demo/seed-demo-school.ts           create the school (refuses if it exists)
 *   npx tsx scripts/demo/seed-demo-school.ts --reset   delete the demo school first, then create it
 *
 * It only ever touches the school with subdomain "ridgeview-demo" and its own users.
 * All data is generated (deterministic random numbers). ID numbers deliberately fail the
 * SA ID checksum, so they can never belong to a real person or block a real learner.
 */
import { config } from 'dotenv';
import { resolve } from 'path';
import { randomUUID } from 'crypto';
import bcrypt from 'bcryptjs';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { discounted, paymentReference, periodKey, periodLabel, type Frequency } from '../../lib/fees-math';
import { DEFAULT_TIMETABLE_CONFIG, toStored } from '../../lib/timetable/config';
import { generateTimetables } from '../../lib/timetable/generate';
import { suggestPeriodsPerWeek } from '../../lib/timetable/suggest';
import type { Requirement } from '../../lib/timetable/types';

config({ path: resolve(process.cwd(), '.env.local') });
config({ path: resolve(process.cwd(), '.env') });

const DRY = process.argv.includes('--dry');
const RESET = process.argv.includes('--reset');

const SUBDOMAIN = 'ridgeview-demo';
const SCHOOL_NAME = 'Ridgeview Secondary School';
const DOMAIN = 'demo.brightcampus.co.za';
const LOGIN_PASSWORD = 'Ridgeview@2026';
const YEARS = [2020, 2021, 2022, 2023, 2024, 2025, 2026];
const CURRENT_YEAR = 2026;
const NOW = new Date();

// ─── Random numbers (deterministic) ──────────────────────────────────────────
let seed = 20260601;
function rnd() {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
const chance = (p: number) => rnd() < p;
function normal(mean = 0, sd = 1) {
    const u = 1 - rnd(), v = rnd();
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
function poisson(l: number) { let k = 0, p = Math.exp(-l), s = p; const u = rnd(); while (u > s && k < 30) { k++; p *= l / k; s += p; } return k; }

// ─── Dates ───────────────────────────────────────────────────────────────────
const D = (s: string, h = 0) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, h)); };
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

const TERMS: Record<number, [string, string][]> = {
    2020: [['2020-01-15', '2020-03-18'], ['2020-06-08', '2020-08-21'], ['2020-08-24', '2020-10-02'], ['2020-10-12', '2020-12-15']],
    2021: [['2021-01-27', '2021-04-23'], ['2021-05-04', '2021-07-09'], ['2021-07-26', '2021-10-01'], ['2021-10-11', '2021-12-15']],
    2022: [['2022-01-12', '2022-04-08'], ['2022-04-19', '2022-06-24'], ['2022-07-18', '2022-09-23'], ['2022-10-03', '2022-12-07']],
    2023: [['2023-01-11', '2023-03-31'], ['2023-04-12', '2023-06-23'], ['2023-07-18', '2023-09-29'], ['2023-10-10', '2023-12-06']],
    2024: [['2024-01-17', '2024-03-20'], ['2024-04-03', '2024-06-14'], ['2024-07-09', '2024-09-20'], ['2024-10-01', '2024-12-11']],
    2025: [['2025-01-15', '2025-03-28'], ['2025-04-08', '2025-06-27'], ['2025-07-22', '2025-10-03'], ['2025-10-13', '2025-12-10']],
    2026: [['2026-01-14', '2026-03-27'], ['2026-04-08', '2026-06-26'], ['2026-07-21', '2026-10-02'], ['2026-10-12', '2026-12-09']],
};
const termCalendar = Object.fromEntries(YEARS.map((y) => [String(y), TERMS[y].map(([start, end], i) => ({ term: i + 1, start, end }))]));

function easter(y: number) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(Date.UTC(y, month - 1, day));
}
function holidays(y: number): Set<string> {
    const out = new Set<string>();
    for (const md of ['01-01', '03-21', '04-27', '05-01', '06-16', '08-09', '09-24', '12-16', '12-25', '12-26']) {
        const d = D(`${y}-${md}`);
        out.add(ymd(d));
        if (d.getUTCDay() === 0) out.add(ymd(addDays(d, 1)));
    }
    const e = easter(y);
    out.add(ymd(addDays(e, -2)));
    out.add(ymd(addDays(e, 1)));
    return out;
}
/** School days of each term: weekdays inside the term that are not public holidays. */
const schoolDays: Record<number, Date[][]> = {};
for (const y of YEARS) {
    const hol = holidays(y);
    schoolDays[y] = TERMS[y].map(([s, e]) => {
        const days: Date[] = [];
        for (let d = D(s); d <= D(e); d = addDays(d, 1)) {
            const wd = d.getUTCDay();
            if (wd !== 0 && wd !== 6 && !hol.has(ymd(d))) days.push(d);
        }
        return days;
    });
}
const dayAt = (y: number, term: number, frac: number) => {
    const days = schoolDays[y][term - 1];
    return days[clamp(Math.round(frac * (days.length - 1)), 0, days.length - 1)];
};

// ─── Names ───────────────────────────────────────────────────────────────────
const FEMALE = ['Ayanda', 'Lindiwe', 'Thandeka', 'Nomvula', 'Zanele', 'Lerato', 'Palesa', 'Naledi', 'Refilwe', 'Kgomotso', 'Boitumelo', 'Mpho', 'Nandi', 'Siphesihle', 'Amahle', 'Lwazi', 'Nokuthula', 'Zinhle', 'Busisiwe', 'Khanyisile', 'Precious', 'Tumelo', 'Karabo', 'Dineo', 'Masego', 'Anika', 'Chloe', 'Emma', 'Jessica', 'Megan', 'Lize', 'Marike', 'Anele', 'Hlengiwe', 'Priya', 'Aisha', 'Zara', 'Fatima', 'Kayla', 'Leah', 'Mbali', 'Nosipho', 'Olwethu', 'Sinethemba', 'Yonela', 'Thato', 'Onalenna', 'Rethabile', 'Keabetswe', 'Samkelisiwe'];
const MALE = ['Sipho', 'Thabo', 'Bongani', 'Sibusiso', 'Mandla', 'Lungelo', 'Kagiso', 'Tshepo', 'Lethabo', 'Katlego', 'Neo', 'Tebogo', 'Sello', 'Themba', 'Andile', 'Siyabonga', 'Musa', 'Nkosinathi', 'Luthando', 'Ofentse', 'Kamogelo', 'Bheki', 'Junior', 'Gift', 'Blessing', 'Liam', 'Ethan', 'Daniel', 'Ruan', 'Pieter', 'Jaco', 'Wian', 'Dylan', 'Joshua', 'Keegan', 'Rohan', 'Yusuf', 'Ziyaad', 'Aiden', 'Mihlali', 'Sandile', 'Xolani', 'Vusi', 'Lwandile', 'Akhona', 'Thulani', 'Mzwandile', 'Karabo', 'Tumi', 'Kabelo'];
const SURNAMES = ['Dlamini', 'Nkosi', 'Ndlovu', 'Khumalo', 'Mokoena', 'Mahlangu', 'Zulu', 'Mthembu', 'Ngcobo', 'Sithole', 'Molefe', 'Mabaso', 'Shabalala', 'Nxumalo', 'Cele', 'Buthelezi', 'Mkhize', 'Radebe', 'Maseko', 'Baloyi', 'Mathebula', 'Hlongwane', 'Masilela', 'Tshabalala', 'Mokwena', 'Modise', 'Letsoalo', 'Phiri', 'Motaung', 'Sibiya', 'Ntuli', 'Gumede', 'Zwane', 'Vilakazi', 'Mazibuko', 'Moloi', 'Nel', 'Botha', 'van Wyk', 'du Plessis', 'Pretorius', 'Smit', 'Venter', 'Jacobs', 'Adams', 'Williams', 'Naidoo', 'Pillay', 'Govender', 'Moodley', 'Essop', 'Cassim', 'Petersen', 'Fortuin', 'Daniels', 'Mabuza', 'Mnisi', 'Kubheka', 'Mbatha', 'Majola'];

// ─── Staff ───────────────────────────────────────────────────────────────────
type StaffKey = 'principal' | 'admin' | 'hodLang' | 'eng' | 'zul1' | 'zul2' | 'hodMath' | 'math' | 'hodSci' | 'sci' | 'tech' | 'hodHum' | 'hum' | 'ems' | 'lo';
type Staff = { key: StaffKey; first: string; last: string; role: 'PRINCIPAL' | 'SCHOOL_ADMIN' | 'HOD' | 'TEACHER'; email: string; quals?: string; dept?: DeptKey; effect: number; userId: string; profileId?: string; login?: boolean };
type DeptKey = 'LANG' | 'MATH' | 'SCI' | 'HUM';
const staffDefs: Omit<Staff, 'userId' | 'effect'>[] = [
    { key: 'principal', first: 'Thandiwe', last: 'Mahlangu', role: 'PRINCIPAL', email: `principal@${DOMAIN}`, login: true },
    { key: 'admin', first: 'Riaan', last: 'Pretorius', role: 'SCHOOL_ADMIN', email: `bursar@${DOMAIN}` },
    { key: 'hodLang', first: 'Nomsa', last: 'Khumalo', role: 'HOD', email: `n.khumalo@${DOMAIN}`, quals: 'BA (English, isiZulu), BEd Hons', dept: 'LANG' },
    { key: 'eng', first: 'Sarah', last: 'Mitchell', role: 'TEACHER', email: `s.mitchell@${DOMAIN}`, quals: 'BA English, PGCE', dept: 'LANG' },
    { key: 'zul1', first: 'Sipho', last: 'Ngcobo', role: 'TEACHER', email: `s.ngcobo@${DOMAIN}`, quals: 'BEd (FET Languages)', dept: 'LANG' },
    { key: 'zul2', first: 'Zanele', last: 'Mthembu', role: 'TEACHER', email: `z.mthembu@${DOMAIN}`, quals: 'BA isiZulu, PGCE', dept: 'LANG' },
    { key: 'hodMath', first: 'Pieter', last: 'van der Merwe', role: 'HOD', email: `hod@${DOMAIN}`, quals: 'BSc Mathematics, BEd Hons', dept: 'MATH', login: true },
    { key: 'math', first: 'Lerato', last: 'Mokoena', role: 'TEACHER', email: `teacher@${DOMAIN}`, quals: 'BEd (Senior & FET Mathematics)', dept: 'MATH', login: true },
    { key: 'hodSci', first: 'Ayesha', last: 'Patel', role: 'HOD', email: `a.patel@${DOMAIN}`, quals: 'BSc Physics, PGCE, MEd', dept: 'SCI' },
    { key: 'sci', first: 'Kagiso', last: 'Molefe', role: 'TEACHER', email: `k.molefe@${DOMAIN}`, quals: 'BSc Life Sciences, PGCE', dept: 'SCI' },
    { key: 'tech', first: 'Johan', last: 'Botha', role: 'TEACHER', email: `j.botha@${DOMAIN}`, quals: 'BTech Engineering, PGCE', dept: 'SCI' },
    { key: 'hodHum', first: 'Fatima', last: 'Essop', role: 'HOD', email: `f.essop@${DOMAIN}`, quals: 'BCom Accounting, PGCE, BEd Hons', dept: 'HUM' },
    { key: 'hum', first: 'Bongani', last: 'Zulu', role: 'TEACHER', email: `b.zulu@${DOMAIN}`, quals: 'BA History & Geography, PGCE', dept: 'HUM' },
    { key: 'ems', first: 'Michelle', last: 'Naidoo', role: 'TEACHER', email: `m.naidoo@${DOMAIN}`, quals: 'BCom, PGCE', dept: 'HUM' },
    { key: 'lo', first: 'Themba', last: 'Sithole', role: 'TEACHER', email: `t.sithole@${DOMAIN}`, quals: 'BEd (Life Orientation, Arts)', dept: 'HUM' },
];
const STAFF_EFFECT: Partial<Record<StaffKey, number>> = { hodLang: 2, eng: 1, zul1: -1, zul2: 1.5, hodMath: 2.5, math: 1, hodSci: 2, sci: -0.5, tech: 0, hodHum: 1.5, hum: -1.5, ems: 0.5, lo: 1 };
const staff = new Map<StaffKey, Staff>(staffDefs.map((s) => [s.key, { ...s, effect: STAFF_EFFECT[s.key] ?? 0, userId: randomUUID(), profileId: s.role === 'HOD' || s.role === 'TEACHER' ? randomUUID() : undefined }]));
const S = (k: StaffKey) => staff.get(k)!;

const DEPTS: Record<DeptKey, { name: string; code: string; hod: StaffKey; id: string }> = {
    LANG: { name: 'Languages', code: 'LANG', hod: 'hodLang', id: randomUUID() },
    MATH: { name: 'Mathematics', code: 'MATH', hod: 'hodMath', id: randomUUID() },
    SCI: { name: 'Sciences & Technology', code: 'SCI', hod: 'hodSci', id: randomUUID() },
    HUM: { name: 'Commerce & Humanities', code: 'HUM', hod: 'hodHum', id: randomUUID() },
};

// ─── Classes and subjects ────────────────────────────────────────────────────
const GRADES = ['8', '9', '10', '11', '12'];
const LETTERS = ['A', 'B'] as const;
type Letter = (typeof LETTERS)[number];
const CLASS_TEACHER: Record<string, StaffKey> = { '8A': 'eng', '8B': 'zul1', '9A': 'tech', '9B': 'ems', '10A': 'sci', '10B': 'hum', '11A': 'zul2', '11B': 'math', '12A': 'hodSci', '12B': 'lo' };
const classes = GRADES.flatMap((g) => LETTERS.map((l) => ({ id: randomUUID(), name: `${g}${l}`, grade: g, letter: l as Letter })));
const classOf = (grade: string, letter: Letter) => classes.find((c) => c.grade === grade && c.letter === letter)!;

type Code = 'ENG' | 'ZUL' | 'MATH' | 'MLIT' | 'NS' | 'SS' | 'TECH' | 'EMS' | 'LO' | 'CA' | 'PHSC' | 'LFSC' | 'GEO' | 'ACC' | 'BSTD' | 'HIST';
const SUBJECT_INFO: Record<Code, { name: string; dept: DeptKey; diff: number; kind: 'lang' | 'math' | 'sci' | 'hum' | 'soft' }> = {
    ENG: { name: 'English Home Language', dept: 'LANG', diff: 3, kind: 'lang' },
    ZUL: { name: 'isiZulu First Additional Language', dept: 'LANG', diff: 5, kind: 'lang' },
    MATH: { name: 'Mathematics', dept: 'MATH', diff: -7, kind: 'math' },
    MLIT: { name: 'Mathematical Literacy', dept: 'MATH', diff: 2, kind: 'math' },
    NS: { name: 'Natural Sciences', dept: 'SCI', diff: -2, kind: 'sci' },
    SS: { name: 'Social Sciences', dept: 'HUM', diff: 0, kind: 'hum' },
    TECH: { name: 'Technology', dept: 'SCI', diff: 1, kind: 'sci' },
    EMS: { name: 'Economic and Management Sciences', dept: 'HUM', diff: -1, kind: 'math' },
    LO: { name: 'Life Orientation', dept: 'HUM', diff: 12, kind: 'soft' },
    CA: { name: 'Creative Arts', dept: 'HUM', diff: 8, kind: 'soft' },
    PHSC: { name: 'Physical Sciences', dept: 'SCI', diff: -6, kind: 'sci' },
    LFSC: { name: 'Life Sciences', dept: 'SCI', diff: -1, kind: 'sci' },
    GEO: { name: 'Geography', dept: 'HUM', diff: -1, kind: 'hum' },
    ACC: { name: 'Accounting', dept: 'HUM', diff: -3, kind: 'math' },
    BSTD: { name: 'Business Studies', dept: 'HUM', diff: 1, kind: 'hum' },
    HIST: { name: 'History', dept: 'HUM', diff: 0, kind: 'hum' },
};
const SP: Code[] = ['ENG', 'ZUL', 'MATH', 'NS', 'SS', 'TECH', 'EMS', 'LO', 'CA'];
const FET_COMPULSORY: Code[] = ['ENG', 'ZUL', 'LO'];
const FET_STREAM: Record<Letter, Code[]> = { A: ['MATH', 'PHSC', 'LFSC', 'GEO'], B: ['MLIT', 'ACC', 'BSTD', 'HIST'] };
function teacherFor(code: Code, grade: string): StaffKey {
    const g = Number(grade);
    switch (code) {
        case 'ENG': return g <= 10 ? 'eng' : 'hodLang';
        case 'ZUL': return g <= 10 ? 'zul1' : 'zul2';
        case 'MATH': return g <= 9 ? 'math' : 'hodMath';
        case 'MLIT': return g <= 11 ? 'math' : 'hodMath';
        case 'NS': return g === 8 ? 'sci' : 'hodSci';
        case 'SS': case 'HIST': return 'hum';
        case 'TECH': case 'GEO': return 'tech';
        case 'EMS': return 'ems';
        case 'LO': return g <= 9 ? 'lo' : 'ems';
        case 'CA': return 'lo';
        case 'PHSC': return 'hodSci';
        case 'LFSC': return 'sci';
        case 'ACC': case 'BSTD': return 'hodHum';
    }
}
type Subject = { id: string; code: Code; grade: string; name: string; optional: boolean; teacher: StaffKey; dept: DeptKey };
const subjects: Subject[] = [];
for (const g of GRADES) {
    const codes = Number(g) <= 9 ? SP : [...FET_COMPULSORY, ...FET_STREAM.A, ...FET_STREAM.B];
    for (const code of codes) {
        subjects.push({ id: randomUUID(), code, grade: g, name: SUBJECT_INFO[code].name, optional: Number(g) >= 10 && !FET_COMPULSORY.includes(code), teacher: teacherFor(code, g), dept: SUBJECT_INFO[code].dept });
    }
}
const subjectBy = (code: Code, grade: string) => subjects.find((s) => s.code === code && s.grade === grade)!;
function classSubjects(grade: string, letter: Letter): Subject[] {
    const codes = Number(grade) <= 9 ? SP : [...FET_COMPULSORY, ...FET_STREAM[letter]];
    return codes.map((c) => subjectBy(c, grade));
}

// ─── Learners and parents (simulated year by year) ──────────────────────────
type Parent = { id: string; first: string; last: string; email: string; phone: string; kids: Learner[]; gender: 'F' | 'M' };
type Learner = {
    id: string; userId: string; first: string; last: string; gender: 'F' | 'M'; birth: Date; idNumber: string;
    ability: number; math: number; lang: number; offsets: Partial<Record<Code, number>>; growth: number;
    absence: number; late: number; payer: 'reliable' | 'late' | 'struggling'; method: string;
    grade: number; letter: Letter; active: boolean; entry: Date; repeats: number; parent: Parent; discount: number; discountReason: string | null;
    yearMarks: Record<number, number[]>;
};
const learners: Learner[] = [];
const parents: Parent[] = [];
const usedIds = new Set<string>();
const usedEmails = new Set<string>(staffDefs.map((s) => s.email));

function fakeIdNumber(birth: Date, gender: 'F' | 'M') {
    for (;;) {
        const yy = String(birth.getUTCFullYear() % 100).padStart(2, '0');
        const mm = String(birth.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(birth.getUTCDate()).padStart(2, '0');
        const seq = String(gender === 'F' ? int(0, 4999) : int(5000, 9999)).padStart(4, '0');
        const body = `${yy}${mm}${dd}${seq}08`;
        let sum = 0;
        for (let i = 0; i < 12; i++) { let d = Number(body[i]); if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; } sum += d; }
        const valid = (10 - (sum % 10)) % 10;
        const id = body + String((valid + int(1, 9)) % 10); // always fails the checksum: never a real person's ID
        if (!usedIds.has(id)) { usedIds.add(id); return id; }
    }
}
const emailSafe = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');
let phoneSeq = 1000;
function newParent(surname: string): Parent {
    const gender = chance(0.7) ? 'F' : 'M';
    const first = pick(gender === 'F' ? FEMALE : MALE);
    let email = `${emailSafe(first)}.${emailSafe(surname)}@${DOMAIN}`;
    for (let n = 2; usedEmails.has(email); n++) email = `${emailSafe(first)}.${emailSafe(surname)}${n}@${DOMAIN}`;
    usedEmails.add(email);
    phoneSeq++;
    const p: Parent = { id: randomUUID(), first, last: surname, email, phone: `0${pick(['72', '73', '76', '79', '82', '83', '84'])} 555 ${String(phoneSeq).slice(-4)}`, kids: [], gender };
    parents.push(p);
    return p;
}

function newLearner(grade: number, year: number, entry: Date): Learner {
    const gender: 'F' | 'M' = chance(0.51) ? 'F' : 'M';
    // ~12% are siblings of a learner already at the school in another grade.
    let parent: Parent | undefined;
    if (chance(0.12)) {
        const options = parents.filter((p) => p.kids.length === 1 && p.kids[0].active && Math.abs(p.kids[0].grade - grade) >= 1);
        if (options.length) parent = pick(options);
    }
    const last = parent ? parent.last : pick(SURNAMES);
    parent ??= newParent(last);
    const ageAtStart = grade + 6 + (chance(0.18) ? 1 : 0);
    const birth = new Date(Date.UTC(year - ageAtStart, int(0, 11), int(1, 28)));
    const r = rnd();
    const absence = r < 0.7 ? 0.015 + rnd() * 0.03 : r < 0.92 ? 0.05 + rnd() * 0.04 : 0.11 + rnd() * 0.09;
    const ability = clamp(normal(57, 12), 22, 92) - (absence - 0.04) * 60;
    const pr = rnd();
    const l: Learner = {
        id: randomUUID(), userId: randomUUID(), first: pick(gender === 'F' ? FEMALE : MALE), last, gender, birth,
        idNumber: fakeIdNumber(birth, gender), ability, math: normal(0, 6), lang: normal(0, 5), offsets: {}, growth: normal(0.3, 1.2),
        absence, late: 0.01 + rnd() * 0.025,
        payer: pr < 0.66 ? 'reliable' : pr < 0.88 ? 'late' : 'struggling',
        method: pick(['EFT', 'EFT', 'EFT', 'EFT', 'DEBIT_ORDER', 'DEBIT_ORDER', 'DEBIT_ORDER', 'CASH', 'CASH', 'CARD']),
        grade, letter: 'A', active: true, entry, repeats: 0, parent, discount: 0, discountReason: null, yearMarks: {},
    };
    for (const c of Object.keys(SUBJECT_INFO) as Code[]) l.offsets[c] = normal(0, 5);
    if (parent.kids.length >= 1) { l.discount = 10; l.discountReason = 'Sibling discount (second child at the school)'; }
    else if (chance(0.04)) { l.discount = 100; l.discountReason = 'Full fee exemption approved by the SGB (household income)'; }
    else if (chance(0.03)) { l.discount = 50; l.discountReason = 'Partial exemption approved by the SGB'; }
    parent.kids.push(l);
    learners.push(l);
    return l;
}
const mathAptitude = (l: Learner) => l.ability + l.math;
function assignLetters(grade: number) {
    const inGrade = learners.filter((l) => l.active && l.grade === grade);
    if (grade >= 10) {
        // FET streams: A = Mathematics & sciences, B = Maths Literacy & commerce. Kept once chosen.
        const unset = inGrade.filter((l) => !(l as Learner & { streamed?: boolean }).streamed);
        const sorted = [...unset].sort((a, b) => mathAptitude(b) - mathAptitude(a));
        let a = inGrade.filter((l) => (l as Learner & { streamed?: boolean }).streamed && l.letter === 'A').length;
        let b = inGrade.length - unset.length - a;
        for (const l of sorted) {
            const wantA = a <= b ? mathAptitude(l) > 52 || a < b - 2 : mathAptitude(l) > 64;
            l.letter = wantA && a < 27 ? 'A' : b < 27 ? 'B' : 'A';
            if (l.letter === 'A') a++; else b++;
            (l as Learner & { streamed?: boolean }).streamed = true;
        }
    } else {
        let a = inGrade.filter((l) => l.letter === 'A' && (l as Learner & { placed?: number }).placed === grade).length;
        let b = inGrade.filter((l) => l.letter === 'B' && (l as Learner & { placed?: number }).placed === grade).length;
        for (const l of inGrade) {
            if ((l as Learner & { placed?: number }).placed === grade) continue;
            l.letter = a <= b ? 'A' : 'B';
            if (l.letter === 'A') a++; else b++;
            (l as Learner & { placed?: number }).placed = grade;
        }
    }
}

const YEAR_EFFECT: Record<number, number> = { 2020: -4.5, 2021: -2.5, 2022: -0.5, 2023: 0.5, 2024: 1.5, 2025: 2.2, 2026: 3 };
const TERM_EFFECT = [1, -1.5, 0.5, -1];
const TYPE_EFFECT: Record<string, number> = { TEST: 0, EXAM: -3, ASSIGNMENT: 4, PROJECT: 4, PRACTICAL: 3, ORAL: 5 };

type AssessmentRow = { id: string; subjectId: string; title: string; type: string; date: Date; totalMarks: number; weight: number; term: number; year: number };
type GradeRow = { id: string; assessmentId: string; learnerId: string; score: number; comments: string | null; createdAt: Date; updatedAt: Date };
type AttendanceRow = { learnerId: string; date: Date; status: string; reason: string | null; createdAt: Date };
type HistoryRow = { id: string; learnerId: string; classId: string; className: string; grade: string; year: number; outcome: string; createdAt: Date };
const assessments: AssessmentRow[] = [];
const grades: GradeRow[] = [];
const attendance: AttendanceRow[] = [];
const history: HistoryRow[] = [];
/** Weighted term marks per learner, subject, year and term, for report comments. */
const termMarks = new Map<string, { sum: number; w: number }>();

function plan(code: Code, term: number, grade: string): { title: string; type: string; weight: number; total: number; at: number }[] {
    const kind = SUBJECT_INFO[code].kind;
    const hand = kind === 'lang' ? { title: 'Essay', type: 'ASSIGNMENT' } : kind === 'sci' ? { title: 'Practical investigation', type: 'PRACTICAL' } : kind === 'math' ? { title: 'Investigation', type: 'PROJECT' } : { title: 'Assignment', type: 'ASSIGNMENT' };
    const oral = kind === 'lang' ? { title: 'Oral presentation', type: 'ORAL' } : hand;
    const finalTitle = grade === '12' ? 'Preparatory Examination' : 'Final Examination';
    if (term === 1) return [{ title: 'Class Test 1', type: 'TEST', weight: 25, total: 50, at: 0.32 }, { ...hand, weight: 25, total: 50, at: 0.62 }, { title: 'Term 1 Test', type: 'TEST', weight: 50, total: 75, at: 0.88 }];
    if (term === 2) return [{ title: 'Class Test 2', type: 'TEST', weight: 20, total: 50, at: 0.25 }, { title: 'Project', type: 'PROJECT', weight: 20, total: 50, at: 0.5 }, { title: 'June Examination', type: 'EXAM', weight: 60, total: 100, at: 0.86 }];
    if (term === 3) return [{ title: 'Class Test 3', type: 'TEST', weight: 25, total: 50, at: 0.3 }, { ...oral, weight: 25, total: 50, at: 0.58 }, { title: 'Term 3 Test', type: 'TEST', weight: 50, total: 75, at: 0.86 }];
    return [{ title: 'Class Test 4', type: 'TEST', weight: 30, total: 50, at: 0.22 }, { title: finalTitle, type: 'EXAM', weight: 70, total: 100, at: grade === '12' ? 0.45 : 0.62 }];
}

const MARK_NOTES = ['Well done!', 'Good effort, check your corrections.', 'See me about this.', 'Excellent work.', 'Show all your working.', 'Big improvement.', 'Careless mistakes, revise this section.', 'Late submission.'];
const ABSENCE_REASONS = ['Sick', 'Sick', 'Sick (doctor\'s note)', 'Family matter', 'Medical appointment', 'Funeral', 'Transport problems'];

function simulateYear(year: number) {
    const active = learners.filter((l) => l.active);
    const subjectAssessments = new Map<string, AssessmentRow[]>();
    // Assessments: one set per grade subject, shared by its classes.
    subjects.forEach((s, si) => {
        const list: AssessmentRow[] = [];
        for (let term = 1; term <= 4; term++) {
            for (const a of plan(s.code, term, s.grade)) {
                const date = dayAt(year, term, clamp(a.at + ((si % 5) - 2) * 0.015, 0, 1));
                list.push({ id: randomUUID(), subjectId: s.id, title: a.title, type: a.type, date: new Date(date.getTime() + 8 * 3600000), totalMarks: a.total, weight: a.weight, term, year });
            }
        }
        subjectAssessments.set(s.id, list);
        assessments.push(...list);
    });

    for (const l of active) {
        const klass = classOf(String(l.grade), l.letter);
        const yearsIn = year - l.entry.getUTCFullYear();
        const marks: number[] = [];
        for (const s of classSubjects(klass.grade, klass.letter)) {
            const info = SUBJECT_INFO[s.code];
            const skill = info.kind === 'math' || info.kind === 'sci' ? l.math : info.kind === 'lang' || info.kind === 'hum' ? l.lang : 0;
            const genderLang = l.gender === 'F' && info.kind === 'lang' ? 1.5 : 0;
            const base = l.ability + skill + (l.offsets[s.code] ?? 0) + info.diff + S(s.teacher).effect + YEAR_EFFECT[year] + l.growth * yearsIn + genderLang;
            let subjSum = 0, subjW = 0;
            for (const a of subjectAssessments.get(s.id)!) {
                if (a.type !== 'EXAM' && chance(0.015)) continue; // absent, no mark
                const pct = clamp(base + TERM_EFFECT[a.term - 1] + (TYPE_EFFECT[a.type] ?? 0) + normal(0, 7), 4, 99);
                const score = Math.round((pct / 100) * a.totalMarks * 2) / 2;
                const at = addDays(a.date, int(3, 9));
                grades.push({ id: randomUUID(), assessmentId: a.id, learnerId: l.id, score, comments: chance(0.06) ? pick(MARK_NOTES) : null, createdAt: at, updatedAt: at });
                const key = `${l.id}|${s.id}|${year}|${a.term}`;
                const tm = termMarks.get(key) ?? { sum: 0, w: 0 };
                tm.sum += (score / a.totalMarks) * 100 * a.weight; tm.w += a.weight;
                termMarks.set(key, tm);
                subjSum += (score / a.totalMarks) * 100 * a.weight; subjW += a.weight;
            }
            if (subjW) marks.push(subjSum / subjW);
        }
        l.yearMarks[year] = marks;

        // Register: every school day of every term.
        schoolDays[year].forEach((days, ti) => {
            const flu = ti === 1 || ti === 2 ? 1.35 : 1;
            for (const d of days) {
                const r = rnd();
                const status = r < l.absence * flu ? 'ABSENT' : r < l.absence * flu + l.late ? 'LATE' : 'PRESENT';
                attendance.push({ learnerId: l.id, date: d, status, reason: status === 'ABSENT' && chance(0.6) ? pick(ABSENCE_REASONS) : null, createdAt: new Date(d.getTime() + 7.5 * 3600000) });
            }
        });
    }
}

function yearEnd(year: number) {
    const closedAt = D(`${year}-12-12`, 10);
    for (const l of learners.filter((x) => x.active)) {
        const klass = classOf(String(l.grade), l.letter);
        const marks = l.yearMarks[year] ?? [];
        const avg = marks.length ? marks.reduce((a, b) => a + b, 0) / marks.length : 50;
        const failing = marks.filter((m) => m < 35).length;
        let outcome: string;
        if (l.grade === 12) outcome = 'LEFT';
        else if (chance(0.025)) outcome = 'LEFT'; // moved to another school
        else if ((avg < 38 || failing >= 3) && l.repeats === 0 && chance(0.6)) outcome = 'REPEATED';
        else outcome = 'PROMOTED';
        history.push({ id: randomUUID(), learnerId: l.id, classId: klass.id, className: klass.name, grade: klass.grade, year, outcome, createdAt: closedAt });
        if (outcome === 'LEFT') l.active = false;
        else if (outcome === 'REPEATED') l.repeats++;
        else l.grade++;
    }
}

function topUp(year: number, first: boolean) {
    const start = D(TERMS[year][0][0]);
    for (const g of [8, 9, 10, 11, 12]) {
        const have = learners.filter((l) => l.active && l.grade === g).length;
        const target = g === 8 ? int(48, 52) : first ? int(44, 50) : 0;
        const transfers = !first && g >= 9 && g <= 11 ? (have < 44 ? int(1, 3) : chance(0.4) ? 1 : 0) : 0;
        const add = g === 8 || first ? Math.max(0, target - have) : transfers;
        for (let i = 0; i < add; i++) {
            const entry = first && g > 8 ? D(`${year - (g - 8)}-01-${String(int(12, 20)).padStart(2, '0')}`) : start;
            newLearner(g, year, entry);
        }
    }
    for (const g of [8, 9, 10, 11, 12]) assignLetters(g);
}

for (const year of YEARS) {
    topUp(year, year === YEARS[0]);
    simulateYear(year);
    if (year < CURRENT_YEAR) yearEnd(year);
}

// ─── The demo family: a Grade 11B learner (here since 2023) and a Grade 8 sibling ──
const demoLearner = learners
    .filter((l) => l.active && l.grade === 11 && l.letter === 'B' && l.repeats === 0 && l.discount === 0 && history.some((h) => h.learnerId === l.id && h.year === 2023 && h.grade === '8'))
    .map((l) => ({ l, avg: (l.yearMarks[2026] ?? []).reduce((a, b) => a + b, 0) / Math.max(1, (l.yearMarks[2026] ?? []).length) }))
    .sort((a, b) => Math.abs(a.avg - 63) - Math.abs(b.avg - 63))[0]?.l;
if (!demoLearner) throw new Error('No suitable demo learner found');
const demoParent = demoLearner.parent;
for (const k of demoParent.kids.filter((k) => k !== demoLearner)) { // keep the demo family to the two children we choose
    demoParent.kids.splice(demoParent.kids.indexOf(k), 1);
    k.parent = newParent(k.last);
    k.parent.kids.push(k);
    if (k.discountReason?.startsWith('Sibling')) { k.discount = 0; k.discountReason = null; }
}
const sibling = learners.find((l) => l.active && l.grade === 8 && l.parent.kids.length === 1 && l.discount === 0 && l.repeats === 0)!;
sibling.parent.kids.splice(sibling.parent.kids.indexOf(sibling), 1);
parents.splice(parents.indexOf(sibling.parent), 1);
usedEmails.delete(sibling.parent.email);
sibling.parent = demoParent;
demoParent.kids.push(sibling);
Object.assign(demoLearner, { first: 'Lindiwe', last: 'Dube', gender: 'F', payer: 'late', method: 'EFT', discount: 0, discountReason: null });
Object.assign(sibling, { first: 'Sizwe', last: 'Dube', gender: 'M', payer: 'late', method: 'EFT', discount: 10, discountReason: 'Sibling discount (second child at the school)' });
usedIds.delete(demoLearner.idNumber); demoLearner.idNumber = fakeIdNumber(demoLearner.birth, 'F');
usedIds.delete(sibling.idNumber); sibling.idNumber = fakeIdNumber(sibling.birth, 'M');
usedEmails.delete(demoParent.email);
Object.assign(demoParent, { first: 'Busisiwe', last: 'Dube', gender: 'F', email: `parent@${DOMAIN}` });
usedEmails.add(demoParent.email);

// ─── Report comments ─────────────────────────────────────────────────────────
const COMMENTS: [number, string[]][] = [
    [80, ['Outstanding work this term. Keep up this excellent standard.', 'Excellent results that show real understanding. Well done.', 'A superb term: consistent, careful and confident work.']],
    [70, ['Very good work this term. Keep challenging yourself.', 'A strong term with very good results. Well done.', 'Very good understanding shown in tests and tasks.']],
    [60, ['Good, steady progress. More revision before tests will lift the marks further.', 'A good term. Keep working consistently.', 'Good work overall; focus on accuracy to reach the next level.']],
    [50, ['Satisfactory results. Regular practice at home will help.', 'A fair term. Ask for help early when something is unclear.', 'Adequate progress; more effort with homework is needed.']],
    [40, ['Moderate results. Extra classes and regular revision are strongly advised.', 'Needs to work harder and complete all homework.', 'Some progress, but basic concepts need more practice.']],
    [0, ['Results are a concern. Please contact the teacher to agree on a support plan.', 'Not yet achieving the required level. Attend extra lessons and catch up on missed work.', 'Serious effort is needed. Support at home and school is required.']],
];
const GENERAL = [
    [70, 'A pleasure to have in class. Shows leadership and a positive attitude. Well done on an excellent term.'],
    [60, 'A good term. Works well with others and is respectful. Keep aiming higher.'],
    [50, 'A satisfactory term. Better organisation and homework routines will help.'],
    [0, 'A difficult term. We would like to meet with parents to plan support together.'],
] as const;
type CommentRow = { id: string; learnerId: string; subjectKey: string; term: number; year: number; comment: string; authorId: string | null; createdAt: Date; updatedAt: Date };
const reportComments: CommentRow[] = [];
const learnerById = new Map(learners.map((l) => [l.id, l]));
const subjectById = new Map(subjects.map((s) => [s.id, s]));
const generalTotals = new Map<string, number[]>();
for (const [key, tm] of termMarks) {
    if (!tm.w) continue;
    const [learnerId, subjectId, y, t] = key.split('|');
    const avg = tm.sum / tm.w;
    const s = subjectById.get(subjectId)!;
    const at = addDays(D(TERMS[Number(y)][Number(t) - 1][1]), -3);
    reportComments.push({ id: randomUUID(), learnerId, subjectKey: subjectId, term: Number(t), year: Number(y), comment: pick(COMMENTS.find(([min]) => avg >= min)![1]), authorId: S(s.teacher).userId, createdAt: at, updatedAt: at });
    const gk = `${learnerId}|${y}|${t}`;
    generalTotals.set(gk, [...(generalTotals.get(gk) ?? []), avg]);
}
const historyBy = new Map(history.map((h) => [`${h.learnerId}|${h.year}`, h]));
for (const [gk, avgs] of generalTotals) {
    const [learnerId, y, t] = gk.split('|');
    const avg = avgs.reduce((a, b) => a + b, 0) / avgs.length;
    const l = learnerById.get(learnerId)!;
    const h = historyBy.get(`${learnerId}|${y}`);
    const klass = h ? classes.find((c) => c.id === h.classId)! : classOf(String(l.grade), l.letter);
    const at = addDays(D(TERMS[Number(y)][Number(t) - 1][1]), -2);
    reportComments.push({ id: randomUUID(), learnerId, subjectKey: 'GENERAL', term: Number(t), year: Number(y), comment: GENERAL.find(([min]) => avg >= min)![1], authorId: S(CLASS_TEACHER[klass.name]).userId, createdAt: at, updatedAt: at });
}

// ─── Fees ────────────────────────────────────────────────────────────────────
type FeeItemRow = { id: string; year: number; grade: string; name: string; amount: number; frequency: Frequency; months: number[]; dueDay: number; active: boolean; createdAt: Date };
type InvoiceRow = { id: string; learnerId: string; feeItemId: string | null; period: string | null; title: string; amount: number; discount: number; dueDate: Date; status: 'PENDING' | 'VOID'; note: string | null; voidReason: string | null; createdById: string; createdAt: Date };
type PaymentRow = { id: string; learnerId: string; amount: number; method: string; reference: string | null; status: 'COMPLETED' | 'REFUNDED'; paidAt: Date; receiptNo: string; note: string | null; recordedById: string; reversedReason: string | null; createdAt: Date };
const feeItems: FeeItemRow[] = [];
const invoices: InvoiceRow[] = [];
const payments: PaymentRow[] = [];
const round10 = (x: number) => Math.round(x / 10) * 10;
for (const y of YEARS) {
    const k = Math.pow(1.065, y - 2020);
    for (const g of GRADES) {
        const fet = Number(g) >= 10;
        const created = D(`${y - 1}-11-20`, 9);
        feeItems.push({ id: randomUUID(), year: y, grade: g, name: 'Tuition', amount: round10((fet ? 1250 : 1100) * k), frequency: 'MONTHLY', months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], dueDay: 7, active: true, createdAt: created });
        feeItems.push({ id: randomUUID(), year: y, grade: g, name: 'Stationery & textbook levy', amount: round10((fet ? 1100 : 900) * k), frequency: 'YEAR', months: [], dueDay: 7, active: true, createdAt: created });
        feeItems.push({ id: randomUUID(), year: y, grade: g, name: 'Sport & culture levy', amount: round10(250 * k), frequency: 'TERM', months: [], dueDay: 7, active: true, createdAt: created });
        if (g === '12') feeItems.push({ id: randomUUID(), year: y, grade: g, name: 'Matric farewell & exam pack', amount: round10(1200 * k), frequency: 'ONCE', months: [], dueDay: 7, active: true, createdAt: created });
    }
}
const bursar = S('admin').userId;
function gradeIn(l: Learner, year: number): string | null {
    const h = historyBy.get(`${l.id}|${year}`);
    if (h) return h.grade;
    if (year === CURRENT_YEAR && l.active) return String(l.grade);
    return null;
}
for (const l of learners) {
    for (const y of YEARS) {
        const g = gradeIn(l, y);
        if (!g || l.entry > D(`${y}-12-31`)) continue;
        if (l.discount >= 100) continue; // exempt: billing runs skip them
        for (const item of feeItems.filter((f) => f.year === y && f.grade === g)) {
            const parts: { part: number | null; due: Date }[] =
                item.frequency === 'MONTHLY' ? item.months.map((m) => ({ part: m, due: D(`${y}-${String(m).padStart(2, '0')}-07`) }))
                : item.frequency === 'TERM' ? [1, 2, 3, 4].map((t) => ({ part: t, due: addDays(D(TERMS[y][t - 1][0]), 21) }))
                : item.frequency === 'YEAR' ? [{ part: null, due: D(`${y}-02-07`) }]
                : [{ part: null, due: D(`${y}-08-07`) }];
            for (const { part, due } of parts) {
                if (due > NOW) continue;
                const d = discounted(item.amount, l.discount);
                invoices.push({
                    id: randomUUID(), learnerId: l.id, feeItemId: item.id, period: periodKey(item.frequency, y, part),
                    title: `${item.name}: ${periodLabel(item.frequency, y, part)}`, amount: d.amount, discount: d.discount,
                    dueDate: due, status: 'PENDING', note: null, voidReason: null, createdById: bursar, createdAt: addDays(due, -int(6, 9)),
                });
            }
        }
    }
}
// A few once-off charges and corrections, as a bursar would add them.
for (const l of learners.filter((x) => x.active && chance(0.05))) {
    const due = D(`2026-${pick(['05', '08', '10'])}-15`);
    invoices.push({ id: randomUUID(), learnerId: l.id, feeItemId: null, period: null, title: pick(['Lost library book', 'Grade excursion', 'Replacement blazer', 'Damaged textbook']), amount: pick([180, 250, 350, 420]), discount: 0, dueDate: due, status: 'PENDING', note: null, voidReason: null, createdById: bursar, createdAt: addDays(due, -7) });
}
const toVoid = invoices.filter((i) => i.feeItemId === null).slice(0, 2);
for (const i of toVoid) { i.status = 'VOID'; i.voidReason = 'Charged in error: book was returned'; }

// Payments: each family's habit decides when and how much they pay.
const byLearner = new Map<string, InvoiceRow[]>();
for (const i of invoices) if (i.status !== 'VOID') byLearner.set(i.learnerId, [...(byLearner.get(i.learnerId) ?? []), i]);
const payDraft: Omit<PaymentRow, 'receiptNo' | 'id' | 'createdAt' | 'recordedById'>[] = [];
for (const l of learners) {
    const list = (byLearner.get(l.id) ?? []).sort((a, b) => +a.dueDate - +b.dueDate);
    if (!list.length) continue;
    const ref = paymentReference({ id: l.id, firstName: l.first, lastName: l.last });
    const byMonth = new Map<string, number>();
    for (const i of list) {
        const k = i.dueDate.toISOString().slice(0, 7);
        byMonth.set(k, (byMonth.get(k) ?? 0) + i.amount);
    }
    let carry = 0;
    const months = [...byMonth.entries()];
    const lastYear = Math.max(...Object.keys(l.yearMarks).map(Number));
    const leavesDebt = !l.active && l.payer !== 'reliable' && chance(0.25); // some leavers never settle their last months
    months.forEach(([month, due], idx) => {
        const [y, m] = month.split('-').map(Number);
        const dueDate = D(`${month}-07`);
        const isCurrent = y === CURRENT_YEAR;
        const monthsToNow = (CURRENT_YEAR - y) * 12 + (NOW.getUTCMonth() + 1 - m);
        let amount = 0, when = dueDate;
        if (l.payer === 'reliable') {
            amount = due; when = l.method === 'DEBIT_ORDER' ? D(`${month}-01`) : addDays(dueDate, -int(0, 6));
        } else if (l.payer === 'late') {
            if (isCurrent && monthsToNow <= 1) { carry += due; return; } // the last month or two still open
            if (chance(0.25) && idx < months.length - 1) { carry += due; return; } // skips, catches up next month
            amount = due + carry; carry = 0; when = addDays(dueDate, int(8, 24));
        } else {
            if (isCurrent && monthsToNow <= int(3, 5)) { carry += due; return; }
            const part = (y < CURRENT_YEAR ? 0.92 + rnd() * 0.1 : 0.6 + rnd() * 0.3);
            amount = Math.round((due + carry) * part / 10) * 10; carry = Math.max(0, due + carry - amount);
            when = addDays(dueDate, int(5, 30));
        }
        if (leavesDebt && y === lastYear && m >= 9) return;
        if (when > NOW || amount <= 0) { carry += due; return; }
        payDraft.push({ learnerId: l.id, amount: Math.round(amount * 100) / 100, method: l.method, reference: l.method === 'EFT' || l.method === 'DEBIT_ORDER' ? ref : null, status: 'COMPLETED', paidAt: new Date(when.getTime() + int(8, 15) * 3600000), note: null, reversedReason: null });
    });
    // Leavers who pay late settle their final account a few weeks after leaving.
    if (carry > 0 && l.payer !== 'reliable' && !l.active && !leavesDebt) {
        const last = list[list.length - 1].dueDate;
        const when = addDays(last, int(20, 45));
        if (when < NOW) payDraft.push({ learnerId: l.id, amount: Math.round(carry * 100) / 100, method: l.method, reference: ref, status: 'COMPLETED', paidAt: when, note: 'Final account settled', reversedReason: null });
    }
}
// Two returned debit orders this year, each followed by the parent paying again.
for (const p of payDraft.filter((x) => x.method === 'DEBIT_ORDER' && x.paidAt.getUTCFullYear() === CURRENT_YEAR && x.paidAt.getUTCMonth() === 8).slice(0, 2)) {
    p.status = 'REFUNDED'; p.reversedReason = 'Debit order returned unpaid by the bank';
    payDraft.push({ ...p, status: 'COMPLETED', reversedReason: null, method: 'EFT', paidAt: addDays(p.paidAt, 9), note: 'Paid by EFT after the returned debit order' });
}
payDraft.sort((a, b) => +a.paidAt - +b.paidAt);
payDraft.forEach((p, i) => payments.push({ ...p, id: randomUUID(), receiptNo: `R${String(i + 1).padStart(5, '0')}`, recordedById: bursar, createdAt: new Date(p.paidAt.getTime() + 2 * 3600000) }));

// ─── Behaviour ───────────────────────────────────────────────────────────────
const MERITS: [string, string][] = [['ACADEMIC', 'Top mark in the class test'], ['ACADEMIC', 'Excellent project work'], ['ACADEMIC', 'Most improved in the term'], ['SPORT', 'Represented the school in athletics'], ['SPORT', 'Soccer first team: man of the match'], ['SPORT', 'Netball team captain'], ['CONDUCT', 'Helped a new learner settle in'], ['CONDUCT', 'Volunteered at the school food drive'], ['CONDUCT', 'Always prepared and respectful'], ['ATTENDANCE', 'Perfect attendance for the term']];
const DEMERITS = ['Homework not done', 'Late for class three times', 'Disrupting the lesson', 'Cellphone used in class', 'Incomplete uniform', 'Bunking a period', 'Rude to a classmate'];
type BehaviorRow = { id: string; learnerId: string; teacherId: string; type: 'MERIT' | 'DEMERIT'; category: string; points: number; reason: string; createdAt: Date };
const behavior: BehaviorRow[] = [];
for (const l of learners) {
    for (const y of YEARS) {
        const g = gradeIn(l, y);
        if (!g) continue;
        const h = historyBy.get(`${l.id}|${y}`);
        const klass = h ? classes.find((c) => c.id === h.classId)! : classOf(String(l.grade), l.letter);
        const teachers = classSubjects(klass.grade, klass.letter).map((s) => S(s.teacher).userId);
        const merits = poisson(clamp((l.ability - 35) / 12, 0.3, 4));
        const demerits = poisson(clamp(0.4 + l.absence * 12 + (55 - l.ability) / 30, 0.1, 3));
        for (let i = 0; i < merits; i++) {
            const [category, reason] = pick(MERITS);
            behavior.push({ id: randomUUID(), learnerId: l.id, teacherId: pick(teachers), type: 'MERIT', category, points: int(1, 3) + (category === 'ACADEMIC' ? 1 : 0), reason, createdAt: new Date(pick(schoolDays[y][int(0, 3)]).getTime() + 11 * 3600000) });
        }
        for (let i = 0; i < demerits; i++) {
            behavior.push({ id: randomUUID(), learnerId: l.id, teacherId: pick(teachers), type: 'DEMERIT', category: 'DISCIPLINE', points: int(1, 3), reason: pick(DEMERITS), createdAt: new Date(pick(schoolDays[y][int(0, 3)]).getTime() + 12 * 3600000) });
        }
    }
}

// ─── 2026 homework (terms 3 and 4) ───────────────────────────────────────────
type HomeworkRow = { id: string; subjectId: string; classId: string; teacherId: string; title: string; description: string; dueDate: Date; reminderSentAt: Date; createdAt: Date };
type HwSubRow = { id: string; homeworkId: string; learnerId: string; note: string | null; submittedAt: Date; grade: number | null; feedback: string | null };
const homework: HomeworkRow[] = [];
const hwSubs: HwSubRow[] = [];
const HW: Record<string, string[]> = {
    lang: ['Read chapter 6 and answer the comprehension questions', 'Write a 250-word argumentative essay', 'Poetry analysis: answer questions 1-5', 'Prepare a 3-minute speech'],
    math: ['Exercise 7.3, numbers 1-15', 'Revision worksheet: functions and graphs', 'Past paper: Paper 1, questions 1-4', 'Financial maths worksheet'],
    sci: ['Write up the practical investigation', 'Revision questions: chapter 9', 'Draw and label the diagram on page 112', 'Past paper: Paper 2, section B'],
    hum: ['Source-based questions on page 88', 'Research task: local economy case study', 'Summarise chapter 5 in a mind map', 'Map work exercise 4'],
    soft: ['Career research: three careers you are interested in', 'Design brief and sketches', 'Reflection journal entry', 'Fitness log for the week'],
};
for (const klass of classes) {
    const inClass = learners.filter((l) => l.active && String(l.grade) === klass.grade && l.letter === klass.letter);
    for (const s of classSubjects(klass.grade, klass.letter)) {
        const tasks = HW[SUBJECT_INFO[s.code].kind];
        [[3, 0.5], [4, 0.18], [4, 0.45]].forEach(([term, frac], i) => {
            const due = new Date(dayAt(2026, term, frac).getTime() + 14 * 3600000);
            const created = addDays(due, -7);
            const hw: HomeworkRow = { id: randomUUID(), subjectId: s.id, classId: klass.id, teacherId: S(s.teacher).userId, title: tasks[i % tasks.length], description: `${s.name}: complete in your workbook and hand in on time.`, dueDate: due, reminderSentAt: addDays(due, -1), createdAt: created };
            homework.push(hw);
            for (const l of inClass) {
                if (!chance(l.ability > 50 ? 0.92 : 0.75)) continue;
                const graded = chance(0.8);
                hwSubs.push({ id: randomUUID(), homeworkId: hw.id, learnerId: l.id, note: chance(0.15) ? 'Done, see my workbook.' : null, submittedAt: addDays(due, -int(0, 3)), grade: graded ? Math.round(clamp(l.ability + normal(5, 10), 20, 100)) : null, feedback: graded && chance(0.3) ? pick(['Neat work', 'Check question 3', 'Well done', 'Show your steps']) : null });
            }
        });
    }
}

// ─── Summary ─────────────────────────────────────────────────────────────────
const activeLearners = learners.filter((l) => l.active);
const activeParents = parents.filter((p) => p.kids.some((k) => k.active));
console.log(`School: ${SCHOOL_NAME} (${SUBDOMAIN})`);
console.log(`Staff ${staff.size} | classes ${classes.length} | subjects ${subjects.length}`);
console.log(`Learners: ${learners.length} in total, ${activeLearners.length} at school now | parents ${parents.length} (${activeParents.length} with a child at school)`);
console.log(`Assessments ${assessments.length} | marks ${grades.length} | attendance ${attendance.length} | class history ${history.length} | report comments ${reportComments.length}`);
console.log(`Fee items ${feeItems.length} | invoices ${invoices.length} | payments ${payments.length} | behaviour ${behavior.length} | homework ${homework.length} (${hwSubs.length} handed in)`);
for (const y of YEARS) {
    const att = attendance.filter((a) => a.date.getUTCFullYear() === y);
    const billed = invoices.filter((i) => i.status !== 'VOID' && i.dueDate.getUTCFullYear() === y).reduce((s, i) => s + i.amount, 0);
    const paid = payments.filter((p) => p.status === 'COMPLETED' && p.paidAt.getUTCFullYear() === y).reduce((s, p) => s + p.amount, 0);
    const ass = new Map(assessments.filter((a) => a.year === y).map((a) => [a.id, a]));
    const pcts = grades.filter((g) => ass.has(g.assessmentId)).map((g) => (g.score / ass.get(g.assessmentId)!.totalMarks) * 100);
    console.log(`  ${y}: learners ${new Set(att.map((a) => a.learnerId)).size}, average ${(pcts.reduce((a, b) => a + b, 0) / pcts.length).toFixed(1)}%, present ${((att.filter((a) => a.status !== 'ABSENT').length / att.length) * 100).toFixed(1)}%, billed R${Math.round(billed).toLocaleString('en-ZA')}, received R${Math.round(paid).toLocaleString('en-ZA')}`);
}
const owed = (l: Learner) => (byLearner.get(l.id) ?? []).reduce((s, i) => s + i.amount, 0) - payments.filter((p) => p.learnerId === l.id && p.status === 'COMPLETED').reduce((s, p) => s + p.amount, 0);
const totalOwed = learners.reduce((s, l) => s + Math.max(0, owed(l)), 0);
console.log(`Outstanding fees: R${Math.round(totalOwed).toLocaleString('en-ZA')} across ${learners.filter((l) => owed(l) > 1).length} accounts (current learners R${Math.round(activeLearners.reduce((s, l) => s + Math.max(0, owed(l)), 0)).toLocaleString('en-ZA')} across ${activeLearners.filter((l) => owed(l) > 1).length}; overpaid ${learners.filter((l) => owed(l) < -1).length})`);
console.log(`Demo learner ${demoLearner.first} ${demoLearner.last}, ${demoLearner.grade}${demoLearner.letter}, ID ${demoLearner.idNumber}, owes R${Math.round(owed(demoLearner))}; sibling ${sibling.first} ${sibling.last}, ${sibling.grade}${sibling.letter}`);

if (DRY) {
    console.log('\nDry run: nothing written.');
    process.exit(0);
}

// ─── Write ───────────────────────────────────────────────────────────────────
const rawUrl = (process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? '').trim();
if (!rawUrl) throw new Error('DIRECT_URL or DATABASE_URL is not set');
const pool = new Pool({ connectionString: rawUrl.replace(/[&?]channel_binding=[^&]*/g, ''), ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 30000 });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

async function inChunks<T>(label: string, rows: T[], size: number, write: (batch: T[]) => Promise<unknown>) {
    for (let i = 0; i < rows.length; i += size) {
        await write(rows.slice(i, i + size));
        if (rows.length > size * 4 && (i / size) % 10 === 0) process.stdout.write(`  ${label}: ${Math.min(i + size, rows.length)}/${rows.length}\n`);
    }
    console.log(`✓ ${label}: ${rows.length}`);
}

async function removeDemoSchool(schoolId: string) {
    const users = await prisma.user.findMany({ where: { schoolId }, select: { id: true } });
    const userIds = users.map((u) => u.id);
    const learnerWhere = { learner: { user: { schoolId } } };
    await prisma.grade.deleteMany({ where: { OR: [learnerWhere, { assessment: { subject: { schoolId } } }] } });
    await prisma.assignmentSubmission.deleteMany({ where: { OR: [learnerWhere, { assessment: { subject: { schoolId } } }] } });
    await prisma.attendance.deleteMany({ where: learnerWhere });
    await prisma.behaviorRecord.deleteMany({ where: { OR: [learnerWhere, { teacherId: { in: userIds } }] } });
    await prisma.pTMBooking.deleteMany({ where: { OR: [{ session: { schoolId } }, learnerWhere] } });
    await prisma.pTMSession.deleteMany({ where: { schoolId } });
    await prisma.aIInsight.deleteMany({ where: learnerWhere });
    await prisma.quizAttempt.deleteMany({ where: learnerWhere });
    await prisma.quiz.deleteMany({ where: { subject: { schoolId } } });
    await prisma.homeworkSubmission.deleteMany({ where: { OR: [{ homework: { schoolId } }, learnerWhere] } });
    await prisma.homework.deleteMany({ where: { schoolId } });
    await prisma.payFastCheckout.deleteMany({ where: { schoolId } });
    await prisma.payment.deleteMany({ where: { OR: [{ schoolId }, { invoice: { schoolId } }] } });
    await prisma.feeInvoice.deleteMany({ where: { schoolId } });
    await prisma.feeItem.deleteMany({ where: { schoolId } });
    await prisma.resource.deleteMany({ where: { subject: { schoolId } } });
    await prisma.assessment.deleteMany({ where: { subject: { schoolId } } });
    await prisma.classSubject.deleteMany({ where: { class: { schoolId } } });
    await prisma.announcement.deleteMany({ where: { schoolId } });
    await prisma.learnerClassHistory.deleteMany({ where: { schoolId } });
    await prisma.reportComment.deleteMany({ where: { schoolId } });
    await prisma.message.deleteMany({ where: { OR: [{ schoolId }, { senderId: { in: userIds } }, { recipientId: { in: userIds } }] } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ schoolId }, { userId: { in: userIds } }] } });
    await prisma.application.deleteMany({ where: { schoolId } });
    await prisma.assetBooking.deleteMany({ where: { OR: [{ asset: { schoolId } }, { userId: { in: userIds } }] } });
    await prisma.asset.deleteMany({ where: { schoolId } });
    await prisma.inviteToken.deleteMany({ where: { schoolId } });
    await prisma.billing.deleteMany({ where: { schoolId } });
    await prisma.subject.deleteMany({ where: { schoolId } });
    await prisma.learnerProfile.deleteMany({ where: { user: { schoolId } } });
    await prisma.parentProfile.deleteMany({ where: { user: { schoolId } } });
    await prisma.class.updateMany({ where: { schoolId }, data: { teacherProfileId: null } });
    await prisma.class.deleteMany({ where: { schoolId } });
    await prisma.department.updateMany({ where: { schoolId }, data: { hodUserId: null } });
    await prisma.teacherProfile.deleteMany({ where: { user: { schoolId } } });
    await prisma.department.deleteMany({ where: { schoolId } });
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.school.update({ where: { id: schoolId }, data: { ownerId: null } });
    await prisma.user.deleteMany({ where: { schoolId } });
    await prisma.school.delete({ where: { id: schoolId } });
}

async function main() {
    const existing = await prisma.school.findUnique({ where: { subdomain: SUBDOMAIN } });
    if (existing) {
        if (!RESET || existing.name !== SCHOOL_NAME) throw new Error(`${existing.name} (${SUBDOMAIN}) already exists. Run with --reset to replace it.`);
        console.log('Removing the existing demo school...');
        await removeDemoSchool(existing.id);
        console.log('✓ removed');
    }
    const clash = await prisma.user.findFirst({ where: { OR: [{ email: { in: [...usedEmails] } }, { idNumber: { in: [...usedIds] } }] }, select: { id: true } });
    if (clash) throw new Error('A user outside the demo school already has one of the demo emails or ID numbers. Stopping.');

    const loginHash = await bcrypt.hash(LOGIN_PASSWORD, 10);
    const otherHash = await bcrypt.hash(randomUUID() + randomUUID(), 10); // nobody knows it: these accounts cannot sign in
    const consent = { privacyConsentAt: D('2026-01-20', 9), privacyConsentVersion: '2026-01' };

    const school = await prisma.school.create({
        data: {
            name: SCHOOL_NAME, subdomain: SUBDOMAIN, tier: 'MEDIUM', isActive: true, primaryColor: '#0F766E',
            contactEmail: `office@${DOMAIN}`, gradesOffered: GRADES, termCalendar: termCalendar as Prisma.InputJsonValue, timetableConfig: DEFAULT_TIMETABLE_CONFIG as unknown as Prisma.InputJsonValue,
            subscriptionStatus: 'ACTIVE', currentPeriodEnd: D('2027-01-31'), tuitionFee: feeItems.find((f) => f.year === 2026 && f.grade === '10' && f.name === 'Tuition')!.amount,
            bankDetails: 'Bank: Demo Bank\nAccount name: Ridgeview Secondary School\nAccount number: 1234 567 890\nBranch code: 000000\nReference: your child\'s payment reference (shown on the statement)',
            feeNote: 'Fees are due by the 7th of each month. Please contact the bursar if you need a payment arrangement.',
            createdAt: D('2019-10-01', 9),
        },
    });
    const schoolId = school.id;
    console.log('✓ school');

    await prisma.user.createMany({
        data: [...staff.values()].map((s) => ({
            id: s.userId, schoolId, role: s.role, email: s.email, password: s.login ? loginHash : otherHash, firstName: s.first, lastName: s.last,
            phoneNumber: `0${pick(['72', '82', '83'])} 555 ${String(int(1000, 9999))}`, isActive: true, mustChangePassword: false, ...consent, createdAt: D('2019-11-01', 9),
        })),
    });
    await prisma.department.createMany({ data: Object.values(DEPTS).map((d) => ({ id: d.id, schoolId, name: d.name, code: d.code, hodUserId: S(d.hod).userId, createdAt: D('2019-11-05', 9) })) });
    await prisma.teacherProfile.createMany({ data: [...staff.values()].filter((s) => s.profileId).map((s) => ({ id: s.profileId!, userId: s.userId, qualifications: s.quals ?? null, departmentId: s.dept ? DEPTS[s.dept].id : null })) });
    console.log('✓ staff, departments');

    await prisma.class.createMany({ data: classes.map((c) => ({ id: c.id, schoolId, name: c.name, grade: c.grade, teacherProfileId: S(CLASS_TEACHER[c.name]).profileId!, createdAt: D('2019-11-10', 9) })) });
    await prisma.subject.createMany({ data: subjects.map((s) => ({ id: s.id, schoolId, name: s.name, code: s.code, grade: s.grade, offering: s.optional ? 'OPTIONAL' : 'COMPULSORY', departmentId: DEPTS[s.dept].id, teacherId: S(s.teacher).profileId!, createdAt: D('2019-11-10', 9) })) });

    // Class subjects with lessons per week, then a clash-free timetable for every class.
    const lessonSlots = DEFAULT_TIMETABLE_CONFIG.days.length * DEFAULT_TIMETABLE_CONFIG.periods.filter((p) => p.kind === 'LESSON').length;
    const csRows: { classId: string; subjectId: string; teacherProfileId: string; periodsPerWeek: number }[] = [];
    const requirements: Requirement[] = [];
    for (const c of classes) {
        const list = classSubjects(c.grade, c.letter);
        const perWeek = suggestPeriodsPerWeek(list.map((s) => s.name), lessonSlots);
        list.forEach((s, i) => {
            const t = S(s.teacher);
            csRows.push({ classId: c.id, subjectId: s.id, teacherProfileId: t.profileId!, periodsPerWeek: perWeek[i] });
            requirements.push({ classId: c.id, className: c.name, subjectId: s.id, subjectName: s.name, teacherProfileId: t.profileId!, teacherName: `${t.first} ${t.last}`, perWeek: perWeek[i] });
        });
    }
    await prisma.classSubject.createMany({ data: csRows });
    const tt = generateTimetables({ config: DEFAULT_TIMETABLE_CONFIG, classIds: classes.map((c) => c.id), requirements, existing: {}, seed: 2026, attempts: 40 });
    for (const c of classes) await prisma.class.update({ where: { id: c.id }, data: { timetable: toStored(DEFAULT_TIMETABLE_CONFIG, tt.grids[c.id]) as unknown as Prisma.InputJsonValue } });
    console.log(`✓ classes, subjects, timetables (${tt.unplaced.reduce((n, u) => n + u.missing, 0)} lessons could not be placed)`);

    // Learners and parents.
    const parentRows = parents.filter((p) => p.kids.length);
    await inChunks('learner accounts', learners, 2000, (b) => prisma.user.createMany({
        data: b.map((l) => ({
            id: l.userId, schoolId, role: 'LEARNER' as const, idNumber: l.idNumber, email: null, password: l === demoLearner ? loginHash : otherHash,
            firstName: l.first, lastName: l.last, isActive: l.active, mustChangePassword: false, ...(l === demoLearner ? consent : {}), createdAt: l.entry,
        })),
    }));
    await inChunks('learner profiles', learners, 2000, (b) => prisma.learnerProfile.createMany({
        data: b.map((l) => ({
            id: l.id, userId: l.userId, grade: String(l.grade), classId: l.active ? classOf(String(l.grade), l.letter).id : null, enrollmentDate: l.entry,
            parentIds: [l.parent.id], feeDiscountPercent: l.discount, feeDiscountReason: l.discountReason,
            feeReminderAt: l.active && l.payer === 'struggling' ? D('2026-11-20', 9) : null,
        })),
    }));
    await inChunks('parent accounts', parentRows, 2000, (b) => prisma.user.createMany({
        data: b.map((p) => ({
            id: p.id, schoolId, role: 'PARENT' as const, email: p.email, password: p === demoParent ? loginHash : otherHash, firstName: p.first, lastName: p.last,
            phoneNumber: p.phone, isActive: p.kids.some((k) => k.active), mustChangePassword: false, ...(p === demoParent ? consent : {}),
            createdAt: new Date(Math.min(...p.kids.map((k) => +k.entry))),
        })),
    }));
    await inChunks('parent profiles', parentRows, 2000, (b) => prisma.parentProfile.createMany({ data: b.map((p) => ({ userId: p.id, learnerIds: p.kids.map((k) => k.id) })) }));

    await inChunks('class history', history, 4000, (b) => prisma.learnerClassHistory.createMany({ data: b.map((h) => ({ ...h, schoolId })) }));
    await inChunks('assessments', assessments, 4000, (b) => prisma.assessment.createMany({ data: b.map((a) => ({ ...a, released: true, createdAt: addDays(a.date, -10), updatedAt: addDays(a.date, 5) })) }));
    await inChunks('marks', grades, 5000, (b) => prisma.grade.createMany({ data: b }));
    await inChunks('attendance', attendance, 6000, (b) => prisma.attendance.createMany({ data: b }));
    await inChunks('report comments', reportComments, 4000, (b) => prisma.reportComment.createMany({ data: b.map((c) => ({ ...c, schoolId })) }));
    await inChunks('fee items', feeItems, 2000, (b) => prisma.feeItem.createMany({ data: b.map((f) => ({ ...f, schoolId, active: f.year === CURRENT_YEAR || f.active, updatedAt: f.createdAt })) }));
    await inChunks('invoices', invoices, 4000, (b) => prisma.feeInvoice.createMany({ data: b.map((i) => ({ ...i, schoolId, updatedAt: i.createdAt })) }));
    await inChunks('payments', payments, 4000, (b) => prisma.payment.createMany({ data: b.map((p) => ({ ...p, schoolId })) }));
    await inChunks('behaviour', behavior, 4000, (b) => prisma.behaviorRecord.createMany({ data: b }));
    await inChunks('homework', homework, 2000, (b) => prisma.homework.createMany({ data: b.map((h) => ({ ...h, schoolId, updatedAt: h.createdAt })) }));
    await inChunks('homework handed in', hwSubs, 4000, (b) => prisma.homeworkSubmission.createMany({ data: b }));

    await extras(schoolId);
}

/** Announcements, messages, notifications, meetings, quizzes, assets, admissions and an audit trail. */
async function extras(schoolId: string) {
    const P = S('principal'), T = S('math'), H = S('hodMath'), A = S('admin');
    const ann = (author: Staff, title: string, content: string, at: string, extra: Record<string, unknown> = {}) => ({ id: randomUUID(), schoolId, authorId: author.userId, title, content, publishedAt: D(at, 8), ...extra });
    await prisma.announcement.createMany({
        data: [
            ann(P, 'Welcome back to Term 1, 2026', 'Welcome to all our learners and families, and a special welcome to our new Grade 8s. School starts at 07:30 sharp on Wednesday 14 January.', '2026-01-12'),
            ann(P, 'Grade 12 class of 2025: 96% pass rate', 'We are proud to share that our matric class of 2025 achieved a 96% pass rate with 41 bachelor passes. Thank you to our learners, teachers and parents.', '2026-01-14'),
            ann(A, 'School fees for 2026', 'The 2026 fee schedule is now on the School fees page. Fees are due by the 7th of each month. Please use your child\'s payment reference for EFTs.', '2026-01-15', { audience: 'PARENTS' }),
            ann(S('hodSci'), 'Grade 10-12 Science Expo', 'The annual Science Expo takes place on 14 May in the school hall. Entry forms are available from your Physical or Life Sciences teacher.', '2026-04-20', { audience: 'LEARNERS' }),
            ann(P, 'June examination timetable', 'The June examinations start on Monday 1 June. The full timetable has been shared with learners. Learners write in full school uniform.', '2026-05-18'),
            ann(P, 'Parent-teacher meetings: Term 3', 'Parent-teacher meetings are on 13 August from 14:30 to 18:00. Book a slot with each teacher on the Meetings page.', '2026-08-03', { audience: 'PARENTS' }),
            ann(S('lo'), 'Heritage Day celebration', 'Learners may wear traditional attire on Thursday 24 September. Join us for performances and food stalls from 10:00.', '2026-09-14'),
            ann(H, 'Grade 12 Mathematics extra classes', 'Extra Mathematics classes for Grade 12 run every Saturday from 09:00 to 12:00 until the final exams.', '2026-07-27', { audience: 'GRADE', grade: '12' }),
            ann(T, '11B: Maths Lit investigation due', 'Reminder: the Term 4 investigation is due on Friday. Bring your workbook to class.', '2026-10-19', { audience: 'CLASS', classId: classOf('11', 'B').id }),
            ann(P, 'Final examinations and reports', 'Final examinations run from 2 to 27 November. Reports will be on BrightCampus from Wednesday 9 December, the last day of school.', '2026-10-26'),
            ann(A, 'Fee statements for December', 'December statements are available on the School fees page. Please settle outstanding balances before 31 December, or contact the bursar to arrange a plan.', '2026-12-01', { audience: 'PARENTS' }),
            ann(P, 'Thank you and happy holidays', 'Thank you for a wonderful 2026. School reopens for 2027 on Wednesday 14 January. Have a safe and restful holiday.', '2026-12-09'),
        ],
    });

    const msg = (from: string, to: string, subject: string, content: string, at: string, read = true) => ({ id: randomUUID(), schoolId, senderId: from, recipientId: to, subject, content, createdAt: D(at, 10), readAt: read ? D(at, 15) : null });
    await prisma.message.createMany({
        data: [
            msg(demoParent.id, T.userId, 'Lindiwe: Maths Lit marks', 'Good afternoon Ms Mokoena. Lindiwe was disappointed with her Term 3 test. Is there anything she can do at home to prepare for the final exam?', '2026-10-05'),
            msg(T.userId, demoParent.id, 'Re: Lindiwe: Maths Lit marks', 'Good afternoon Mrs Dube. Lindiwe works hard in class. I have shared past papers on BrightCampus; two papers a week before the exam will help a lot. She is also welcome at our Tuesday afternoon support class.', '2026-10-06'),
            msg(demoParent.id, T.userId, 'Re: Lindiwe: Maths Lit marks', 'Thank you so much. She will attend on Tuesdays.', '2026-10-06'),
            msg(demoParent.id, A.userId, 'November school fees', 'Good day. Please note we will pay November and December together on the 20th. Apologies for the delay.', '2026-11-12'),
            msg(A.userId, demoParent.id, 'Re: November school fees', 'Thank you for letting us know, Mrs Dube. Noted on the account.', '2026-11-13', false),
            msg(H.userId, P.userId, 'Grade 12 Maths: preparatory exam results', 'Thandiwe, the 12A preparatory exam average is 61%, up from 57% last year. Six learners are below 40%; they have been placed in the Saturday classes.', '2026-09-28'),
            msg(P.userId, H.userId, 'Re: Grade 12 Maths: preparatory exam results', 'Thank you Pieter, good progress. Please send me the list of the six learners so we can call their parents in.', '2026-09-28'),
            msg(H.userId, T.userId, 'Grade 9 moderation', 'Lerato, please put five Grade 9 June exam scripts (top, middle, bottom) on my desk by Friday for moderation.', '2026-06-22'),
            msg(T.userId, H.userId, 'Re: Grade 9 moderation', 'Done, they are in the tray in your office.', '2026-06-25'),
            msg(P.userId, T.userId, 'Thank you', 'Lerato, thank you for organising the Maths Olympiad entries this year. Great work.', '2026-08-18'),
            msg(A.userId, P.userId, 'Fee collection: November', 'Collection for November is at 91% of what was billed. 23 families have been sent reminders; most have arrangements.', '2026-11-30', false),
        ],
    });

    const note = (userId: string, title: string, message: string, type: 'ACADEMIC' | 'BILLING' | 'BEHAVIOR' | 'ATTENDANCE' | 'SYSTEM', at: string, link: string | null, isRead = false) => ({ id: randomUUID(), userId, title, message, type, link, createdAt: D(at, 9), isRead });
    const parentReminders = parents.filter((p) => p.kids.some((k) => k.active && k.payer === 'struggling'));
    await prisma.notification.createMany({
        data: [
            note(P.userId, 'Final reports are ready', 'Term 4 marks have been captured for all classes. Reports are available to parents.', 'SYSTEM', '2026-12-09', '/dashboard/performance'),
            note(P.userId, 'Fee reminders sent', `${parentReminders.length} parents were sent a school fees reminder.`, 'BILLING', '2026-11-20', '/dashboard/principal/fees', true),
            note(T.userId, 'Homework handed in', '11B handed in "Past paper: Paper 1, questions 1-4". 3 learners have not handed in yet.', 'ACADEMIC', '2026-11-04', '/dashboard/teacher/homework'),
            note(T.userId, 'Message from Busisiwe Dube', 'Lindiwe: Maths Lit marks', 'SYSTEM', '2026-10-05', '/dashboard/messages', true),
            note(H.userId, 'Department results', 'Final examination marks for Mathematics are complete. Open Performance to compare classes.', 'ACADEMIC', '2026-12-04', '/dashboard/performance'),
            note(demoParent.id, 'Reports are available', 'Term 4 reports for Lindiwe and Sizwe are now available.', 'ACADEMIC', '2026-12-09', '/dashboard/parent'),
            note(demoParent.id, 'School fees reminder', 'Lindiwe and Sizwe: please settle the outstanding balance. Use the payment reference on your statement.', 'BILLING', '2026-12-01', '/dashboard/parent/billing'),
            note(demoParent.id, 'Merit awarded', 'Sizwe received a merit: Most improved in the term.', 'BEHAVIOR', '2026-11-18', '/dashboard/parent', true),
            note(demoLearner.userId, 'New marks released', 'Your Mathematical Literacy Final Examination mark is available.', 'ACADEMIC', '2026-12-03', '/dashboard/learner'),
            note(demoLearner.userId, 'Your report is ready', 'Your Term 4 report is ready. Open Reports to view or download it.', 'ACADEMIC', '2026-12-09', '/dashboard/learner/report'),
            ...parentReminders.filter((p) => p !== demoParent).map((p) => note(p.id, 'School fees reminder', 'Please settle the outstanding school fees balance or contact the bursar to arrange a plan.', 'BILLING', '2026-11-20', '/dashboard/parent/billing')),
        ],
    });

    // Parent-teacher meetings (Term 3).
    for (const teacher of [T, H]) {
        const sessionId = randomUUID();
        const start = new Date(Date.UTC(2026, 7, 13, 12, 30)), end = new Date(Date.UTC(2026, 7, 13, 16, 0)); // 14:30-18:00 SAST
        await prisma.pTMSession.create({ data: { id: sessionId, schoolId, teacherId: teacher.userId, date: D('2026-08-13'), startTime: start, endTime: end, slotDuration: 10, createdAt: D('2026-08-03', 9) } });
        const taught = new Set(subjects.filter((s) => s.teacher === teacher.key).map((s) => s.grade));
        const kids = learners.filter((l) => l.active && taught.has(String(l.grade)) && l.parent !== demoParent).slice(0, 14);
        if (teacher === T) kids.unshift(demoLearner);
        await prisma.pTMBooking.createMany({
            data: kids.slice(0, 15).map((k, i) => ({ id: randomUUID(), sessionId, learnerId: k.id, parentId: k.parent.id, startTime: new Date(+start + i * 600000), endTime: new Date(+start + (i + 1) * 600000), status: i % 7 === 5 ? 'NOSHOW' as const : 'COMPLETED' as const, createdAt: D('2026-08-05', 9) })),
        });
    }

    // Quizzes for Grade 9 Mathematics.
    const m9 = subjectBy('MATH', '9');
    type QuizDef = { title: string; qs: [string, string[], number][] };
    const quizzes: QuizDef[] = [
        { title: 'Algebraic expressions: quick check', qs: [['Simplify 3x + 2x', ['5x', '6x', '5x²', '3x²'], 0], ['Expand 2(x + 4)', ['2x + 4', '2x + 8', 'x + 8', '2x + 6'], 1], ['What is the coefficient of x in 7x - 3?', ['-3', '3', '7', 'x'], 2], ['Simplify a × a × a', ['3a', 'a³', 'a + 3', '3a³'], 1], ['If x = 2, what is 3x² ?', ['12', '36', '6', '18'], 0]] },
        { title: 'Straight-line geometry', qs: [['Angles on a straight line add up to', ['90°', '180°', '270°', '360°'], 1], ['Vertically opposite angles are', ['supplementary', 'equal', 'complementary', 'adjacent'], 1], ['Co-interior angles between parallel lines add up to', ['90°', '360°', '180°', '120°'], 2], ['Angles around a point add up to', ['180°', '360°', '90°', '270°'], 1], ['Corresponding angles between parallel lines are', ['equal', 'supplementary', 'always 90°', 'different'], 0]] },
    ];
    const grade9 = learners.filter((l) => l.active && l.grade === 9);
    for (const [qi, q] of quizzes.entries()) {
        const quizId = randomUUID();
        const qRows = q.qs.map(([text, opts, correct]) => ({ id: randomUUID(), text, opts: opts.map((o, oi) => ({ id: randomUUID(), text: o, isCorrect: oi === correct })) }));
        await prisma.quiz.create({ data: { id: quizId, subjectId: m9.id, title: q.title, description: 'Five questions. You can only submit once.', timeLimit: 15, isPublished: true, createdAt: D(qi ? '2026-10-20' : '2026-08-10', 9) } });
        await prisma.quizQuestion.createMany({ data: qRows.map((r) => ({ id: r.id, quizId, text: r.text, points: 1 })) });
        await prisma.quizOption.createMany({ data: qRows.flatMap((r) => r.opts.map((o) => ({ ...o, questionId: r.id }))) });
        const attempts: { id: string; quizId: string; learnerId: string; score: number; startedAt: Date; completedAt: Date }[] = [];
        const answers: { attemptId: string; questionId: string; selectedOptionId: string }[] = [];
        for (const l of grade9.filter(() => chance(0.85))) {
            const attemptId = randomUUID();
            let right = 0;
            for (const r of qRows) {
                const correct = chance(clamp((l.ability + l.math) / 85, 0.25, 0.97));
                const opt = correct ? r.opts.find((o) => o.isCorrect)! : pick(r.opts.filter((o) => !o.isCorrect));
                if (correct) right++;
                answers.push({ attemptId, questionId: r.id, selectedOptionId: opt.id });
            }
            const startedAt = D(qi ? '2026-10-21' : '2026-08-11', int(14, 19));
            attempts.push({ id: attemptId, quizId, learnerId: l.id, score: (right / qRows.length) * 100, startedAt, completedAt: new Date(+startedAt + int(4, 14) * 60000) });
        }
        await prisma.quizAttempt.createMany({ data: attempts });
        await prisma.quizAnswer.createMany({ data: answers });
    }
    await prisma.quiz.create({ data: { subjectId: subjectBy('MLIT', '11').id, title: 'Finance: interest and inflation (draft)', description: 'Not published yet.', timeLimit: 20, isPublished: false } });

    // Assets and bookings.
    const assetRows = [
        ...['Mathematics Grade 12 textbook', 'Physical Sciences Grade 11 textbook', 'English Home Language anthology', 'Accounting Grade 10 textbook', 'Life Sciences Grade 12 textbook'].flatMap((n, i) => [1, 2, 3].map((k) => ({ name: `${n} #${k}`, category: 'BOOKS', identifier: `BK-${100 + i * 10 + k}`, replacementPrice: 420 + i * 30, isBookable: false }))),
        ...[1, 2, 3, 4, 5, 6].map((k) => ({ name: `Learner laptop ${k}`, category: 'ELECTRONICS', identifier: `LT-${k.toString().padStart(3, '0')}`, replacementPrice: 7800, isBookable: true })),
        { name: 'Data projector (Hall)', category: 'ELECTRONICS', identifier: 'PJ-001', replacementPrice: 9500, isBookable: true },
        { name: 'Data projector (Science lab)', category: 'ELECTRONICS', identifier: 'PJ-002', replacementPrice: 9500, isBookable: true },
        { name: 'Microscope set (10)', category: 'LAB', identifier: 'LB-010', replacementPrice: 15000, isBookable: true },
        { name: 'Electricity kit', category: 'LAB', identifier: 'LB-021', replacementPrice: 3200, isBookable: true },
        { name: 'PA sound system', category: 'ELECTRONICS', identifier: 'AV-001', replacementPrice: 12500, isBookable: true },
        { name: 'Soccer kit (first team)', category: 'SPORTS', identifier: 'SP-001', replacementPrice: 6400, isBookable: true },
    ];
    const assetIds = assetRows.map(() => randomUUID());
    const staffIds = [...staff.values()].map((s) => s.userId);
    await prisma.asset.createMany({
        data: assetRows.map((a, i) => {
            const status = i === 4 ? 'LOST' : a.category === 'BOOKS' ? (i % 3 === 2 ? 'AVAILABLE' : 'CHECKED_OUT') : i === 17 ? 'MAINTENANCE' : 'AVAILABLE';
            const holder = status === 'CHECKED_OUT' ? (a.category === 'BOOKS' ? pick(activeLearners).userId : pick(staffIds)) : null;
            return { id: assetIds[i], schoolId, ...a, status: status as 'AVAILABLE' | 'CHECKED_OUT' | 'MAINTENANCE' | 'LOST', assignedToId: holder, createdAt: D('2025-01-20', 9) };
        }),
    });
    const bookable = assetRows.map((a, i) => ({ a, id: assetIds[i] })).filter((x) => x.a.isBookable);
    await prisma.assetBooking.createMany({
        data: [
            { assetId: bookable.find((x) => x.a.identifier === 'PJ-001')!.id, userId: P.userId, startDate: D('2026-11-25', 8), endDate: D('2026-11-25', 12), status: 'RETURNED' as const },
            { assetId: bookable.find((x) => x.a.identifier === 'PJ-002')!.id, userId: S('hodSci').userId, startDate: D('2026-10-14', 8), endDate: D('2026-10-14', 14), status: 'RETURNED' as const },
            { assetId: bookable.find((x) => x.a.identifier === 'LB-010')!.id, userId: S('sci').userId, startDate: D('2027-01-20', 8), endDate: D('2027-01-22', 14), status: 'APPROVED' as const },
            { assetId: bookable.find((x) => x.a.identifier === 'LT-001')!.id, userId: T.userId, startDate: D('2027-01-15', 8), endDate: D('2027-01-16', 14), status: 'PENDING' as const },
            { assetId: bookable.find((x) => x.a.identifier === 'AV-001')!.id, userId: S('lo').userId, startDate: D('2026-09-24', 8), endDate: D('2026-09-24', 14), status: 'RETURNED' as const },
        ],
    });

    // Admissions for 2027.
    const apps: [string, string, string, 'PENDING' | 'REVIEWING' | 'APPROVED' | 'REJECTED', string | null][] = [
        ['Amahle', 'Ntuli', '8', 'PENDING', null], ['Ethan', 'Jacobs', '8', 'PENDING', null], ['Naledi', 'Moloi', '8', 'PENDING', null], ['Yusuf', 'Cassim', '8', 'PENDING', null],
        ['Thato', 'Modise', '8', 'REVIEWING', 'Interview booked for 20 January.'], ['Leah', 'Smit', '8', 'REVIEWING', 'Waiting for the latest school report.'], ['Sandile', 'Mbatha', '10', 'REVIEWING', 'Transfer from another province: check subject choices.'],
        ['Karabo', 'Phiri', '8', 'APPROVED', 'Accepted. Place in 8A.'], ['Dylan', 'Fortuin', '11', 'REJECTED', 'Grade 11 is full for 2027; added to the waiting list.'], ['Mbali', 'Kubheka', '9', 'PENDING', null],
    ];
    await prisma.application.createMany({ data: apps.map(([f, l, g, status, notes], i) => ({ schoolId, firstName: f, lastName: l, email: `${emailSafe(f)}.${emailSafe(l)}.apply@${DOMAIN}`, grade: g, status, notes, createdAt: D(`2026-${String(8 + (i % 4)).padStart(2, '0')}-${String(3 + i * 2).padStart(2, '0')}`, 10) })) });

    // A short audit trail for the fee and year-end screens.
    const audit: { schoolId: string; userId: string; action: string; entity: string; entityId: string; details: Prisma.InputJsonValue; createdAt: Date }[] = [];
    for (const y of YEARS.slice(0, -1)) audit.push({ schoolId, userId: P.userId, action: 'YEAR_END_MOVE', entity: 'SCHOOL', entityId: schoolId, details: { year: y }, createdAt: D(`${y}-12-12`, 10) });
    for (let m = 1; m <= 11; m++) audit.push({ schoolId, userId: A.userId, action: 'BILL_FEES', entity: 'FEE_INVOICE', entityId: 'bulk', details: { period: `2026-${String(m).padStart(2, '0')}` }, createdAt: D(`2026-${String(m).padStart(2, '0')}-01`, 8) });
    audit.push({ schoolId, userId: A.userId, action: 'SEND_FEE_REMINDERS', entity: 'PARENT', entityId: 'bulk', details: { parents: parentReminders.length }, createdAt: D('2026-11-20', 9) });
    for (const p of payments.filter((x) => x.paidAt.getUTCFullYear() === CURRENT_YEAR).slice(-25)) audit.push({ schoolId, userId: A.userId, action: 'RECORD_PAYMENT', entity: 'PAYMENT', entityId: p.id, details: { amount: p.amount, receiptNo: p.receiptNo }, createdAt: p.createdAt });
    await prisma.auditLog.createMany({ data: audit });
    console.log('✓ announcements, messages, notifications, meetings, quizzes, assets, admissions, audit trail');
}

main()
    .then(() => {
        console.log('\nDone. Sign in with password', LOGIN_PASSWORD);
        console.log(`  Principal: principal@${DOMAIN}`);
        console.log(`  HOD (Mathematics): hod@${DOMAIN}`);
        console.log(`  Teacher: teacher@${DOMAIN}`);
        console.log(`  Parent: parent@${DOMAIN}`);
        console.log(`  Learner (ID number): ${demoLearner.idNumber}`);
    })
    .catch((e) => { console.error(e); process.exitCode = 1; })
    .finally(async () => { await prisma.$disconnect(); await pool.end(); });
