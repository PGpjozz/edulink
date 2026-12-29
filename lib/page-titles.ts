import { BRAND_DEFAULTS } from '@/lib/branding';

const PAGE_TITLES: Record<string, string> = {
    '/dashboard/teacher': 'My subjects',
    '/dashboard/teacher/homework': 'Homework',
    '/dashboard/teacher/gradebook': 'Gradebook',
    '/dashboard/teacher/behavior': 'Behaviour',
    '/dashboard/teacher/quizzes': 'Quizzes',
    '/dashboard/teacher/lesson-materials': 'Lesson materials',
    '/dashboard/teacher/meetings': 'Meetings',
    '/dashboard/teacher/ai-assistant': 'Report comments',
    '/dashboard/teacher/report-comments': 'Report comments',
    '/dashboard/principal/report-comments': 'Report comments',
    '/dashboard/principal/import': 'Import',
    '/dashboard/principal/year-end': 'Year end',
    '/dashboard/principal/sa-sams': 'Mark schedules',
    '/dashboard/hod': 'Department',
    '/dashboard/hod/analytics': 'Analytics',
    '/dashboard/parent': 'My children',
    '/dashboard/parent/notifications': 'Alerts',
    '/dashboard/parent/homework': 'Homework',
    '/dashboard/parent/meetings': 'Meetings',
    '/dashboard/learner': 'My progress',
    '/dashboard/learner/homework': 'Homework',
    '/dashboard/learner/library': 'Library',
    '/dashboard/learner/quizzes': 'Quizzes',
    '/dashboard/learner/report': 'Report',
    '/dashboard/principal': 'Overview',
    '/dashboard/principal/classes': 'Classes',
    '/dashboard/principal/learners': 'Learners',
    '/dashboard/performance': 'Performance',
    '/dashboard/principal/users': 'People & accounts',
    '/dashboard/principal/subjects': 'Subjects',
    '/dashboard/principal/departments': 'Departments',
    '/dashboard/principal/analytics': 'Data hub',
    '/dashboard/principal/behavior': 'Behaviour',
    '/dashboard/principal/admissions': 'Admissions',
    '/dashboard/principal/finance': 'School fees',
    '/dashboard/principal/fees': 'School fees',
    '/dashboard/principal/finances': 'School finances',
    '/dashboard/parent/billing': 'School fees',
    '/dashboard/principal/settings': 'Settings',
    '/dashboard/ask': 'Ask BrightCampus',
    '/dashboard/messages': 'Messages',
    '/dashboard/announcements': 'Announcements',
    '/dashboard/announcements/new': 'New announcement',
    '/dashboard/school-owner': 'Overview',
    '/dashboard/school-owner/invites': 'Invites',
    '/dashboard/provider': 'Overview',
    '/dashboard/provider/onboard': 'Onboard school',
    '/dashboard/provider/enquiries': 'Website enquiries',
    '/dashboard/provider/schools': 'Schools',
    '/dashboard/provider/billing': 'Billing',
    '/dashboard/provider/audit': 'Audit',
    '/dashboard/change-password': 'Change password',
    '/dashboard/principal/timetable': 'Timetable',
    '/dashboard/principal/assets': 'Library & assets',
    '/dashboard/principal/audit-logs': 'Audit log',
    '/dashboard/principal/subscription': 'Subscription',
    '/dashboard/learner/badges': 'House points',
    '/dashboard/school-owner/permissions': 'Permissions',
};

export function getPageTitle(pathname: string): string {
    if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname];

    if (pathname.startsWith('/dashboard/teacher/subject/')) return 'Subject';
    if (pathname.startsWith('/dashboard/teacher/class/')) return 'Class';
    if (pathname.startsWith('/dashboard/teacher/gradebook/')) return 'Gradebook';
    if (pathname.startsWith('/dashboard/parent/child/')) return 'Child';
    if (pathname.startsWith('/dashboard/principal/classes/')) return 'Class';
    if (pathname.startsWith('/dashboard/principal')) return 'Principal';
    if (pathname.startsWith('/dashboard/teacher')) return 'Teaching';
    if (pathname.startsWith('/dashboard/parent')) return 'Parent';
    if (pathname.startsWith('/dashboard/learner')) return 'Learner';
    if (pathname.startsWith('/dashboard/hod')) return 'Department';

    return BRAND_DEFAULTS.appName;
}
