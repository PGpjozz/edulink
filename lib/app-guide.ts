/**
 * What Ask BrightCampus knows about the staff side of the app. Update a page's notes when the page changes.
 * scripts/smoke/ai-chat.test.ts fails when a page in the staff menu has no entry or another name here.
 */

export type GuidePage = {
    path: string;
    /** The page's name in the menu. */
    name: string;
    /** Who has it in their menu. */
    who: string;
    notes: string;
};

const ADMINS = 'school owner, principal and school admin';
const TEACHERS = 'staff who teach';
const EVERYONE = 'all staff';

export const APP_GUIDE: GuidePage[] = [
    // Running the school
    { path: '/dashboard/principal', name: 'Overview', who: ADMINS, notes: 'Numbers for the school, quick actions, and the "Get your school ready" checklist: term dates, logo, classes, subjects, teachers, learners, parents and timetable, in that order.' },
    { path: '/dashboard/principal/analytics', name: 'Data hub', who: ADMINS, notes: 'What needs attention this term, with a Download Excel button. Learners to follow up lists learners with warning signs (attendance under 80%, a subject below 40%, an average down 10 points or more, or 3 or more demerits) with links to message their parents. Attendance shows the trend by week, the days with most absence, and each class. Missing records shows classes that missed registers and subjects without marks. Behaviour and School fees give totals. Filter by term and grade.' },
    { path: '/dashboard/principal/learners', name: 'Learners', who: ADMINS, notes: 'Search and filter every learner (no parent linked, low attendance, low average, owes fees). Click a learner for details, parents and Reset password. Select learners to Move to class or Deactivate them; deactivated learners keep their records and can be switched back on. Download makes an Excel list.' },
    { path: '/dashboard/principal/users', name: 'People & accounts', who: ADMINS, notes: 'Add user creates one learner, parent, teacher, HOD or admin and shows the first password once. Edit changes a name, email, class, a learner\'s ID number or a parent\'s sign-in cellphone number, switches the account between Active and Deactivated, and has an "Also teaches" switch for a principal, admin or HOD who teaches. The Children button on a parent links that parent to their children. Reset password gives someone a temporary password.' },
    { path: '/dashboard/principal/classes', name: 'Classes', who: ADMINS, notes: 'Add class, then Open a class to change its name or form teacher, see its class list, add a learner, and use Subjects to link the subjects it takes and choose who teaches each one. A teacher can only set homework or enter marks once they are given their subjects.' },
    { path: '/dashboard/principal/admissions', name: 'Admissions', who: ADMINS, notes: 'Has a link to the school\'s public application form to share with families. Approve creates the learner account, creates the parent account or links the one they have, and shows the sign-in details once. Reject cannot be undone. The grades on the form are chosen under Settings.' },
    { path: '/dashboard/principal/import', name: 'Import', who: ADMINS, notes: 'Adds many learners with their parents, or staff, from a spreadsheet. Download the template, fill it in, upload it, check the rows, then import. Classes must exist first. A parent without an email signs in with their cellphone number, and a learner without an SA ID can have a passport number or an empty ID, which gives them a learner number (BC- and 7 digits). Download the sign-in details at the end: the passwords are shown only once.' },
    { path: '/dashboard/principal/subjects', name: 'Subjects', who: ADMINS, notes: 'Add the subjects each grade takes, as compulsory for the whole grade or only for chosen classes. The Teachers button sets one teacher for all classes or one per class. Edit puts a subject in a department.' },
    { path: '/dashboard/principal/departments', name: 'Departments', who: ADMINS, notes: 'Add a department, then use Choose subjects and Assign HOD.' },
    { path: '/dashboard/principal/timetable', name: 'Timetable', who: ADMINS, notes: 'Set the Bell schedule (days, periods and breaks), then Lessons per week, then Generate all classes. Click a period to change, swap or lock a lesson. Nothing is saved until you click Save; then teachers, learners and parents see it.' },
    { path: '/dashboard/principal/report-comments', name: 'Report comments', who: ADMINS, notes: 'Write subject and class teacher comments for report cards. "Draft empty comments" fills in a suggested comment for each learner without one; check them, then Save.' },
    { path: '/dashboard/principal/sa-sams', name: 'Mark schedules', who: ADMINS, notes: 'Term marks for a class or subject with ID numbers, as Excel, CSV or print. For SA-SAMS, pick a subject and open Fill a SA-SAMS mark sheet: export the sheet from SA-SAMS to Excel (menu 12.3.12.1), copy the whole sheet into BrightCampus, check the learners and tasks, copy the marks back into the sheet and import it in SA-SAMS (12.3.12.2). BrightCampus does not send marks to SA-SAMS by itself.' },
    { path: '/dashboard/principal/behavior', name: 'Behaviour', who: ADMINS, notes: 'Every merit and demerit in the school.' },
    { path: '/dashboard/principal/whatsapp', name: 'WhatsApp', who: ADMINS, notes: 'Connect the school\'s own WhatsApp Business number, manage message templates, monthly limits and automatic alerts, and record which parents agreed to WhatsApp. WhatsApp only goes to parents who agreed.' },
    { path: '/dashboard/principal/fees', name: 'School fees', who: ADMINS, notes: 'Set the Fee structure per grade, Create invoices, then click a learner to see their statement, record a payment or add a charge. Payments cover the oldest unpaid fees first. Send fee reminders tells the parents of learners who owe. Banking details for statements are under Payment details.' },
    { path: '/dashboard/principal/finances', name: 'School finances', who: ADMINS, notes: 'Money in and money out. Record expenses (category, who was paid, a photo of the slip) and other income such as donations. School fees come in by themselves from payments on School fees, so do not record them again. Budget sets a yearly amount for each category. Report shows a month or the whole year against the budget, to print or download to Excel for the governing body. A wrong entry is cancelled with a reason, never deleted. It is not payroll, tax or a bank balance.' },
    { path: '/dashboard/principal/year-end', name: 'Year end', who: ADMINS, notes: 'Moves learners to next year\'s classes, sets who repeats and who leaves. Capture all marks and comments and create next year\'s classes first. Undo is on the same page.' },
    { path: '/dashboard/principal/assets', name: 'Library & assets', who: ADMINS, notes: 'The school\'s books and equipment, booking requests, and what is on loan to learners. "Left school" there shows items still out with learners who have left; deactivating a learner or moving them out at year end also warns about these.' },
    { path: '/dashboard/principal/subscription', name: 'Subscription', who: ADMINS, notes: 'What the school pays BrightCampus, its invoices, and BrightCampus Pro.' },
    { path: '/dashboard/principal/audit-logs', name: 'Audit log', who: ADMINS, notes: 'Who changed what, and when.' },
    { path: '/dashboard/principal/settings', name: 'Settings', who: ADMINS, notes: 'School logo, main colour, term dates and the grades on the application form.' },
    { path: '/dashboard/school-owner', name: 'Overview', who: 'school owner', notes: 'The owner\'s home page.' },
    { path: '/dashboard/school-owner/invites', name: 'Invites', who: 'school owner', notes: 'Create an invite link for a staff member, who then sets their own password.' },
    { path: '/dashboard/school-owner/permissions', name: 'Permissions', who: 'school owner', notes: 'Give one staff member extra permissions.' },
    { path: '/dashboard/hod', name: 'Department', who: 'heads of department', notes: 'The subjects and teachers in the HOD\'s department.' },
    { path: '/dashboard/hod/analytics', name: 'Department analytics', who: 'heads of department', notes: 'Averages for the department\'s subjects.' },

    // Teaching
    { path: '/dashboard/teacher', name: 'My subjects', who: TEACHERS, notes: 'The teacher\'s subjects, form classes and timetable. "Manage assessments" on a subject opens it: Create assessment, click Mark to enter marks, and use the switch to release marks to learners and parents or hide them. The same subject page has Learning Resources, where a document is either shared with learners or uploaded for teachers only. Attendance on a form class opens the register: mark each learner present, late or absent, and save. Parents of absent or late learners are told once; saving again only alerts parents of learners whose mark changed. The monthly register is there too.' },
    { path: '/dashboard/teacher/learners', name: 'My learners', who: TEACHERS, notes: 'How each learner the teacher teaches is doing and who needs help.' },
    { path: '/dashboard/teacher/gradebook', name: 'Gradebook', who: TEACHERS, notes: 'Open grades on a subject to see every mark in one table, type marks or paste a column from Excel, Save marks, and Download Excel. An empty cell means not marked yet.' },
    { path: '/dashboard/teacher/homework', name: 'Homework', who: `${TEACHERS}, heads of department and ${ADMINS}`, notes: 'Set homework for one or more classes with a due date and an attachment. Learners and parents see it straight away. Open it to see who handed in and to give marks and feedback.' },
    { path: '/dashboard/teacher/report-comments', name: 'Report comments', who: TEACHERS, notes: 'Write subject comments, and class teacher comments for a form class. "Draft empty comments" suggests one for each learner without a comment; check them, then Save.' },
    { path: '/dashboard/teacher/behavior', name: 'Behaviour', who: TEACHERS, notes: '"Award / deduct points" records a merit or demerit with a category and a reason.' },
    { path: '/dashboard/teacher/quizzes', name: 'Quizzes', who: TEACHERS, notes: 'Multiple-choice quizzes that learners do in the app. New quiz writes one by hand; Draft with AI writes one to check. Learners see it once it is published. Results shows how they did.' },
    { path: '/dashboard/teacher/lesson-materials', name: 'Lesson materials', who: TEACHERS, notes: 'AI drafts of lesson plans, worksheets, homework, and tests or exam papers with a memorandum, based on the school\'s documents. Download them for Word: they are not saved in the app.' },
    { path: '/dashboard/teacher/meetings', name: 'Meetings', who: TEACHERS, notes: 'New session opens times that parents of the teacher\'s learners can book.' },
    { path: '/dashboard/teacher/assets', name: 'Books & assets', who: TEACHERS, notes: '"Lend items" hands out textbooks or devices to a whole class or to one or more learners, and can record the number written inside each book. Tick items to change their Book numbers or to record what comes back, is damaged or is lost. Learners, parents and the teacher are reminded in the app the day after the return date, then weekly.' },

    // Everyone
    { path: '/dashboard/performance', name: 'Performance', who: EVERYONE, notes: 'Results by grade, class, subject, teacher and learner, with who needs support. Filter by year, term, grade, class and subject, and Download Excel.' },
    { path: '/dashboard/announcements', name: 'Announcements', who: EVERYONE, notes: '"Post announcement" sends a notice to the whole school or to chosen grades or classes, now or later, in the app and on WhatsApp if the school connected it. "Draft with AI" writes a first version.' },
    { path: '/dashboard/messages', name: 'Messages', who: EVERYONE, notes: 'Private messages to parents, learners and colleagues, or to a whole class or grade. "Attach a file" in an open chat sends up to 5 files (4 MB each) with a message; only the sender and the person who gets it can open them.' },
    { path: '/dashboard/staff-reports', name: 'Staff reports', who: EVERYONE, notes: 'New report sends a weekly or term report, incident, concern or request to the HOD or principal, who can reply and mark it resolved.' },
];

const GENERAL_NOTES = `- The menu is on the left; on a phone, open it with the menu button at the top. Search (Ctrl+K on a computer) finds any page or person.
- People who have more than one role can switch between them with "Active role" in the menu.
- Staff and parents sign in with their email, and learners with their ID or passport number. A parent without an email signs in with their cellphone number, and a learner without an ID with their learner number. Everyone chooses their own password the first time.
- "Forgot password?" on the sign-in page emails a reset link, so it only works for people with an email address on their account. For anyone else, such as most learners and some parents, a school owner, principal or school admin uses Reset password under People & accounts. Teachers ask one of them.
- A reset shows a temporary password once. Give it to the person privately; they choose their own at the next sign-in. A school admin can't reset a principal or owner, and a principal can't reset an owner. A deactivated account must be switched on first. To change your own password, use "Forgot password?" on the sign-in page.
- Report cards show marks that were released, with the saved report comments. Learners and parents open them under Report card in their own menu.
- Parents see only the children linked to them. If a parent sees no child, link them under People & accounts.
- Learners and parents cannot see anything marked "Teachers only".`;

export function appGuideText(): string {
    return `${GENERAL_NOTES}\n\nPages:\n${APP_GUIDE.map((p) => `- ${p.name} (${p.path}), for ${p.who}: ${p.notes}`).join('\n')}`;
}

const PATHS = new Set(APP_GUIDE.map((p) => p.path));

/** Pages Claude pointed to that really exist, without repeats. */
export const knownPages = (paths: string[]) => [...new Set(paths)].filter((p) => PATHS.has(p)).slice(0, 3);
