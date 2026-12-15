import {
    Assignment,
    AutoAwesome,
    BarChart,
    Campaign,
    EventAvailable,
    EventRepeat,
    HowToReg,
    MenuBook,
    NotificationsActive,
    RateReview,
    TableChart,
    UploadFile,
} from '@mui/icons-material';
import type { ReactNode } from 'react';

/** Everything on the public website that is words, in one place. Keep each claim true to what the product does. */

export const NAV = [
    { label: 'Features', href: '#features' },
    { label: 'Why BrightCampus', href: '#why' },
    { label: 'Pricing', href: '#pricing' },
    { label: 'FAQ', href: '#faq' },
    { label: 'Contact', href: '#contact' },
];

export type Feature = { icon: ReactNode; title: string; desc: string };

export const FEATURE_GROUPS: { title: string; items: Feature[] }[] = [
    {
        title: 'The school day',
        items: [
            { icon: <EventAvailable />, title: 'Attendance registers', desc: 'Teachers mark the register in class on a phone or laptop. Monthly registers download to Excel.' },
            { icon: <Assignment />, title: 'Homework', desc: 'Teachers set work for the classes they teach. Learners hand in online, teachers mark, parents see it all.' },
            { icon: <TableChart />, title: 'Timetables', desc: 'Build the school timetable once. Teachers, learners and parents each see their own week.' },
        ],
    },
    {
        title: 'Marks and reports',
        items: [
            { icon: <MenuBook />, title: 'Gradebook', desc: 'Weighted term marks per subject. Paste marks straight from a spreadsheet.' },
            { icon: <RateReview />, title: 'Report cards and comments', desc: 'Term reports with teacher comments, ready to print or read on a phone.' },
            { icon: <BarChart />, title: 'SA-SAMS mark schedules', desc: 'Class and subject mark schedules with ID numbers, ready to capture in SA-SAMS or download to Excel.' },
        ],
    },
    {
        title: 'The school office',
        items: [
            { icon: <HowToReg />, title: 'Online admissions', desc: 'Parents apply on your school’s own page. You review applications in one list.' },
            { icon: <UploadFile />, title: 'Import from Excel', desc: 'Load learners, parents and staff from a spreadsheet. Every row is checked before anything is saved.' },
            { icon: <EventRepeat />, title: 'Year end', desc: 'Promote, repeat or release learners in a few clicks, with marks on screen and an undo.' },
        ],
    },
    {
        title: 'Parents and communication',
        items: [
            { icon: <NotificationsActive />, title: 'Parent notifications', desc: 'Parents hear about new marks, homework, due dates and absences.' },
            { icon: <Campaign />, title: 'Announcements and messages', desc: 'Reach the whole school, a grade, a class or one family.' },
            { icon: <AutoAwesome />, title: 'Data hub and study advisor', desc: 'See results across the school, and give learners an AI study advisor.' },
        ],
    },
];

export const AUDIENCES = [
    {
        title: 'Principals',
        desc: 'One overview of classes, staff and learners. A setup checklist, year end with undo, and every list downloadable to Excel.',
        image: '/marketing/principal-office.jpg',
        alt: 'A principal reading a class list in her office',
    },
    {
        title: 'Teachers',
        desc: 'Only the classes and subjects you teach. Mark the register, set homework, and enter marks the way you would in a spreadsheet.',
        image: '/marketing/teacher-register.jpg',
        alt: 'A teacher marking the register beside a laptop',
    },
    {
        title: 'Parents',
        desc: 'Sign in on a phone and see today: homework due, new marks and attendance, for each of your children.',
        image: '/marketing/parent-phone.jpg',
        alt: 'A parent checking a school message on a phone',
    },
];

export const WHY = [
    {
        title: 'Made for South African schools',
        desc: 'Four school terms, SA ID numbers, SA-SAMS mark schedules, rand amounts and dates the way South Africans write them.',
    },
    {
        title: 'Works on any phone',
        desc: 'No app store needed. It runs in the phone’s browser and can be added to the home screen like an app.',
    },
    {
        title: 'Your school’s own look',
        desc: 'Your logo, name and colours on every screen, and your own web address for admissions and sign-in.',
    },
    {
        title: 'Privacy built in',
        desc: 'Each school’s data is kept apart, people see only what their role allows, and changes are recorded in an audit log. Made with POPIA in mind.',
    },
];

export const STEPS = [
    {
        n: '1',
        title: 'We set the school up with you',
        desc: 'Classes, teachers and the first learners are loaded from your spreadsheets. You do not start from a blank screen.',
    },
    {
        n: '2',
        title: 'Teachers start with the register',
        desc: 'Start with one grade marking attendance and homework, so staff get used to the routine.',
    },
    {
        n: '3',
        title: 'Parents join',
        desc: 'Each parent signs in on their phone and sees their own child. That is when the school knows it is working.',
    },
];

export const FAQ = [
    {
        q: 'How much does it cost?',
        a: 'R12,50 per learner per month, with every feature included. You pay only for active learners: learners who have left are not charged. There are no separate plans or feature limits.',
    },
    {
        q: 'Do parents need to download an app?',
        a: 'No. BrightCampus works in any phone’s web browser. Parents can add it to their home screen so it opens like an app.',
    },
    {
        q: 'Can we bring our learners in from Excel?',
        a: 'Yes. Download our Excel template, fill it in (or paste from your existing lists) and upload it. Every row is checked first and nothing is saved until you confirm.',
    },
    {
        q: 'Does it work with SA-SAMS?',
        a: 'BrightCampus makes term mark schedules per class and subject, with learner ID numbers, ready to capture in SA-SAMS. They also download as Excel or CSV.',
    },
    {
        q: 'Who can see learners’ information?',
        a: 'Only people at your school, and only what their role needs: teachers see the classes they teach, parents see their own children. Each school’s data is kept separate.',
    },
    {
        q: 'What happens at the end of the year?',
        a: 'The year-end tool promotes learners to their next class, keeps those who repeat, and releases those who leave, with their marks on screen. Last year’s class lists and marks stay available, and you can undo.',
    },
    {
        q: 'Can it carry our school’s name and logo?',
        a: 'Yes. Your logo, name and colours appear on every screen, on the sign-in page and on your admissions page.',
    },
];
