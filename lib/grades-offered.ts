export const ALL_GRADES = ['R', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];

/** Keeps only real grades, in school order. */
export const cleanGrades = (raw: unknown): string[] => (Array.isArray(raw) ? ALL_GRADES.filter((g) => raw.map(String).includes(g)) : []);

/** Grades on the public application form: the school's own choice, else the grades it has classes in, else all. */
export function applicationGrades(chosen: unknown, classGrades: string[]): string[] {
    const own = cleanGrades(chosen);
    if (own.length) return own;
    const fromClasses = cleanGrades(classGrades);
    return fromClasses.length ? fromClasses : ALL_GRADES;
}
