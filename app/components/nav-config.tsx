import type { ReactNode } from 'react';
import {
    AccountBalanceWallet,
    AppRegistration,
    AutoAwesome,
    WhatsApp,
    Assignment,
    BarChart as BarChartIcon,
    Book,
    Class,
    Dashboard,
    EmojiEvents as EmojiEventsIcon,
    Event,
    Grade,
    History as HistoryIcon,
    Inventory,
    MenuBook as MenuBookIcon,
    Message,
    Notifications,
    Person,
    QuestionAnswer,
    ReceiptLong,
    RateReview,
    School,
    Settings,
    UploadFile,
    Groups,
    EventRepeat,
    TableChart,
    AccountTree,
    MarkEmailUnread,
    Summarize,
    Insights,
    LibraryBooks,
    ContactSupport,
} from '@mui/icons-material';
import { type DashboardRole, roleForNav } from '@/lib/dashboard-roles';

export type NavLink = {
    label: string;
    icon: ReactNode;
    path: string;
    badge?: 'alerts' | 'messages';
    /** Shown only when the school can use AI (Pro). */
    ai?: boolean;
    /** Extra words quick search should match. */
    keywords?: string;
};
export type NavSection = {
    title?: string;
    /** Folded away by default (pages used a few times a year). */
    collapsedByDefault?: boolean;
    items: NavLink[];
};

const L = {
    ask: { label: 'Ask BrightCampus', icon: <ContactSupport />, path: '/dashboard/ask', ai: true, keywords: 'ai chat help how to question topic' },
    messages: { label: 'Messages', icon: <Message />, path: '/dashboard/messages', badge: 'messages', keywords: 'chat inbox' },
    announcements: { label: 'Announcements', icon: <Notifications />, path: '/dashboard/announcements', keywords: 'notice news' },
    performance: { label: 'Performance', icon: <BarChartIcon />, path: '/dashboard/performance', keywords: 'analytics results marks trends compare history pass rate' },
    homeworkStaff: { label: 'Homework', icon: <Assignment />, path: '/dashboard/teacher/homework', keywords: 'assignments tasks' },
    staffReports: { label: 'Staff reports', icon: <Summarize />, path: '/dashboard/staff-reports', keywords: 'report hod principal incident weekly concern' },
} satisfies Record<string, NavLink>;

const TEACHING: NavLink[] = [
    L.ask,
    { label: 'My subjects', icon: <Book />, path: '/dashboard/teacher', keywords: 'classroom assessments' },
    { label: 'My learners', icon: <Insights />, path: '/dashboard/teacher/learners', keywords: 'pupils students top performing at risk class list' },
    { label: 'Gradebook', icon: <MenuBookIcon />, path: '/dashboard/teacher/gradebook', keywords: 'marks grades' },
    L.performance,
    L.homeworkStaff,
    { label: 'Report comments', icon: <RateReview />, path: '/dashboard/teacher/report-comments', keywords: 'reports' },
    { label: 'Behaviour', icon: <EmojiEventsIcon />, path: '/dashboard/teacher/behavior', keywords: 'merits demerits behavior' },
    { label: 'Quizzes', icon: <QuestionAnswer />, path: '/dashboard/teacher/quizzes', keywords: 'tests' },
    { label: 'Lesson materials', icon: <AutoAwesome />, path: '/dashboard/teacher/lesson-materials', ai: true, keywords: 'ai lesson plan worksheet homework memorandum test exam paper assessment' },
    { label: 'Meetings', icon: <Event />, path: '/dashboard/teacher/meetings', keywords: 'parent teacher' },
    { label: 'Books & assets', icon: <LibraryBooks />, path: '/dashboard/teacher/assets', keywords: 'textbooks issue lend return lost' },
];

function adminSections(): NavSection[] {
    return [
        {
            items: [
                { label: 'Overview', icon: <Dashboard />, path: '/dashboard/principal', keywords: 'home setup' },
                L.ask,
                L.performance,
                { label: 'Data hub', icon: <BarChartIcon />, path: '/dashboard/principal/analytics', keywords: 'analytics finance behaviour attendance at risk registers missing marks follow up' },
            ],
        },
        {
            title: 'People',
            items: [
                { label: 'Learners', icon: <School />, path: '/dashboard/principal/learners', keywords: 'pupils students attendance marks filter sort' },
                { label: 'People & accounts', icon: <Person />, path: '/dashboard/principal/users', keywords: 'users learners staff teachers parents accounts passwords' },
                { label: 'Classes', icon: <Class />, path: '/dashboard/principal/classes', keywords: 'register' },
                { label: 'Admissions', icon: <AppRegistration />, path: '/dashboard/principal/admissions', keywords: 'applications enrol' },
                { label: 'Import', icon: <UploadFile />, path: '/dashboard/principal/import', keywords: 'spreadsheet csv excel bulk' },
            ],
        },
        {
            title: 'Teaching & learning',
            items: [
                { label: 'Subjects', icon: <Book />, path: '/dashboard/principal/subjects' },
                { label: 'Departments', icon: <AccountTree />, path: '/dashboard/principal/departments', keywords: 'hod' },
                { label: 'Timetable', icon: <TableChart />, path: '/dashboard/principal/timetable', keywords: 'periods bells' },
                L.homeworkStaff,
                { label: 'Report comments', icon: <RateReview />, path: '/dashboard/principal/report-comments', keywords: 'reports' },
                { label: 'Mark schedules', icon: <MenuBookIcon />, path: '/dashboard/principal/sa-sams', keywords: 'sa-sams export marks' },
                { label: 'Behaviour', icon: <EmojiEventsIcon />, path: '/dashboard/principal/behavior', keywords: 'merits demerits discipline behavior' },
            ],
        },
        {
            title: 'Communication',
            items: [
                L.announcements,
                L.messages,
                L.staffReports,
                { label: 'WhatsApp', icon: <WhatsApp />, path: '/dashboard/principal/whatsapp', keywords: 'whatsapp business meta templates consent sms' },
            ],
        },
        {
            title: 'School admin',
            collapsedByDefault: true,
            items: [
                { label: 'School fees', icon: <ReceiptLong />, path: '/dashboard/principal/fees', keywords: 'fees invoices payments outstanding debtors statement' },
                { label: 'School finances', icon: <AccountBalanceWallet />, path: '/dashboard/principal/finances', keywords: 'accounting expenses income budget suppliers slips spending governing body sgb report' },
                { label: 'Year end', icon: <EventRepeat />, path: '/dashboard/principal/year-end', keywords: 'promote promotion next year' },
                { label: 'Library & assets', icon: <Inventory />, path: '/dashboard/principal/assets', keywords: 'books inventory' },
                { label: 'Subscription', icon: <ReceiptLong />, path: '/dashboard/principal/subscription', keywords: 'plan billing pay' },
                { label: 'Audit log', icon: <HistoryIcon />, path: '/dashboard/principal/audit-logs', keywords: 'history' },
                { label: 'Settings', icon: <Settings />, path: '/dashboard/principal/settings', keywords: 'logo colour term dates branding' },
            ],
        },
    ];
}

function withoutDuplicates(sections: NavSection[]): NavSection[] {
    const seen = new Set<string>();
    return sections
        .map((s) => ({
            ...s,
            items: s.items.filter((i) => {
                if (seen.has(i.path)) return false;
                seen.add(i.path);
                return true;
            }),
        }))
        .filter((s) => s.items.length > 0);
}

export function getNavSections(activeRole: string, primaryRole: string, hasTeacherProfile: boolean, hasAi = false): NavSection[] {
    const sections = allSections(activeRole, primaryRole, hasTeacherProfile);
    return hasAi ? sections : sections.map((s) => ({ ...s, items: s.items.filter((i) => !i.ai) }));
}

function allSections(activeRole: string, primaryRole: string, hasTeacherProfile: boolean): NavSection[] {
    const navRole = roleForNav(activeRole as DashboardRole, primaryRole);
    const teaching: NavSection = { title: 'My teaching', items: TEACHING };

    switch (navRole) {
        case 'PROVIDER':
            return [
                {
                    items: [
                        { label: 'Overview', icon: <Dashboard />, path: '/dashboard/provider' },
                        { label: 'Onboard', icon: <AppRegistration />, path: '/dashboard/provider/onboard' },
                        { label: 'Enquiries', icon: <MarkEmailUnread />, path: '/dashboard/provider/enquiries', keywords: 'leads contact website' },
                        { label: 'Schools', icon: <School />, path: '/dashboard/provider/schools' },
                        { label: 'Billing', icon: <ReceiptLong />, path: '/dashboard/provider/billing' },
                        { label: 'Audit', icon: <HistoryIcon />, path: '/dashboard/provider/audit' },
                    ],
                },
            ];
        case 'SCHOOL_OWNER':
            return withoutDuplicates([
                {
                    items: [
                        { label: 'Overview', icon: <Dashboard />, path: '/dashboard/school-owner' },
                        { label: 'Invites', icon: <Person />, path: '/dashboard/school-owner/invites' },
                        { label: 'Permissions', icon: <Settings />, path: '/dashboard/school-owner/permissions' },
                        { label: 'Subscription', icon: <ReceiptLong />, path: '/dashboard/principal/subscription' },
                    ],
                },
                ...adminSections().map((s) => (s.title ? s : { ...s, title: 'School operations' })),
                ...(hasTeacherProfile ? [teaching] : []),
            ]);
        case 'PRINCIPAL':
        case 'SCHOOL_ADMIN':
            return withoutDuplicates([...adminSections(), ...(hasTeacherProfile ? [teaching] : [])]);
        case 'HOD':
            return withoutDuplicates([
                {
                    title: 'Department',
                    items: [
                        { label: 'Department', icon: <Dashboard />, path: '/dashboard/hod' },
                        L.ask,
                        L.performance,
                        { label: 'Department analytics', icon: <BarChartIcon />, path: '/dashboard/hod/analytics' },
                    ],
                },
                ...(hasTeacherProfile ? [teaching] : [{ items: [L.homeworkStaff] }]),
                { title: 'Communication', items: [L.announcements, L.messages, L.staffReports] },
            ]);
        case 'TEACHER':
            return [teaching, { title: 'Communication', items: [L.announcements, L.messages, L.staffReports] }];
        case 'LEARNER':
            return [
                {
                    items: [
                        { label: 'My progress', icon: <Grade />, path: '/dashboard/learner', keywords: 'marks home' },
                        { label: 'Homework', icon: <Assignment />, path: '/dashboard/learner/homework' },
                        { label: 'Quizzes', icon: <QuestionAnswer />, path: '/dashboard/learner/quizzes' },
                        { label: 'Report card', icon: <Summarize />, path: '/dashboard/learner/report', keywords: 'report card results term year' },
                        { label: 'Library', icon: <Book />, path: '/dashboard/learner/library', keywords: 'books resources' },
                        { label: 'House points', icon: <EmojiEventsIcon />, path: '/dashboard/learner/badges', keywords: 'badges merits' },
                    ],
                },
                { title: 'Communication', items: [L.announcements, L.messages] },
            ];
        case 'PARENT':
            return [
                {
                    items: [
                        { label: 'My children', icon: <Groups />, path: '/dashboard/parent', keywords: 'home today' },
                        { label: 'Progress', icon: <Grade />, path: '/dashboard/parent/progress', keywords: 'marks results subjects term' },
                        { label: 'Report card', icon: <Summarize />, path: '/dashboard/parent/report', keywords: 'report card results term year' },
                        { label: 'Homework', icon: <Assignment />, path: '/dashboard/parent/homework' },
                        { label: 'Meetings', icon: <Event />, path: '/dashboard/parent/meetings', keywords: 'parent teacher' },
                        { label: 'School fees', icon: <ReceiptLong />, path: '/dashboard/parent/billing', keywords: 'fees pay balance statement invoice' },
                    ],
                },
                {
                    title: 'Communication',
                    items: [
                        { label: 'Alerts', icon: <Notifications />, path: '/dashboard/parent/notifications', badge: 'alerts' },
                        L.announcements,
                        L.messages,
                        { label: 'WhatsApp updates', icon: <WhatsApp />, path: '/dashboard/parent/whatsapp', keywords: 'whatsapp opt in consent notifications' },
                    ],
                },
            ];
        default:
            return [];
    }
}

/** Every page in the user's menu, for quick search. */
export function flatNav(sections: NavSection[]): (NavLink & { section?: string })[] {
    return sections.flatMap((s) => s.items.map((i) => ({ ...i, section: s.title })));
}
