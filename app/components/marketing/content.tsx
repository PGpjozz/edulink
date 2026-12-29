import {
    Article,
    Assignment,
    AttachFile,
    BarChart,
    Campaign,
    EmojiEvents,
    EventAvailable,
    EventRepeat,
    Forum,
    Groups,
    HowToReg,
    Insights,
    Inventory2,
    LockReset,
    MenuBook,
    Payments,
    Quiz,
    RateReview,
    SummarizeOutlined,
    TableChart,
    UploadFile,
    WhatsApp,
} from '@mui/icons-material';
import type { ReactNode } from 'react';
import { CHAT_QUESTIONS_PER_DRAFT, DRAFTS_PER_ASSESSMENT, PRO_LEARNERS_PER_DRAFT } from '@/lib/provider-pricing';

/** Everything on the public website that is words, in one place. Keep each claim true to what the product does. */

const NAV = [
    { label: 'Features', href: '#features' },
    { label: 'WhatsApp', href: '#communication' },
    { label: 'Why BrightCampus', href: '#why' },
    { label: 'Pricing', href: '#pricing' },
    { label: 'FAQ', href: '#faq' },
    { label: 'Contact', href: '#contact' },
];

/** The menu. AI tools has a link only while its section is shown. */
export function navItems(showAi: boolean) {
    return showAi ? [NAV[0], { label: 'AI tools', href: '#ai' }, ...NAV.slice(1)] : NAV;
}

export type Feature = { icon: ReactNode; title: string; desc: string };

export const FEATURE_GROUPS: { title: string; items: Feature[] }[] = [
    {
        title: 'The school day',
        items: [
            { icon: <EventAvailable />, title: 'Attendance registers', desc: 'Teachers mark the register in class on a phone or laptop. Parents can be told about absences straight away, and monthly registers download to Excel.' },
            { icon: <Assignment />, title: 'Homework', desc: 'Teachers set work for the classes they teach. Learners hand in online, teachers mark, parents see it all.' },
            { icon: <TableChart />, title: 'Timetables', desc: 'Build the school timetable once. Teachers, learners and parents each see their own week.' },
        ],
    },
    {
        title: 'Teaching and assessment',
        items: [
            { icon: <MenuBook />, title: 'Gradebook', desc: 'Weighted term marks per subject. Paste marks straight from a spreadsheet.' },
            { icon: <Quiz />, title: 'Online quizzes', desc: 'Multiple-choice quizzes with an optional time limit. Marked the moment a learner submits, and teachers can edit them later.' },
            { icon: <EmojiEvents />, title: 'Behaviour and house points', desc: 'Record merits and concerns, run house points, and let learners earn badges.' },
        ],
    },
    {
        title: 'Reports and results',
        items: [
            { icon: <RateReview />, title: 'Report cards and comments', desc: 'Term and full-year reports with teacher comments, ready to print or read on a phone.' },
            { icon: <BarChart />, title: 'SA-SAMS mark schedules', desc: 'Class and subject mark schedules with ID numbers, ready to capture in SA-SAMS or download to Excel.' },
            { icon: <Insights />, title: 'Performance analytics', desc: 'Results by learner, class, subject and department, so principals and HODs see who needs help. Learners get study tips based on their marks.' },
        ],
    },
    {
        title: 'Parents and communication',
        items: [
            { icon: <WhatsApp />, title: 'WhatsApp on your school’s number', desc: 'Send messages and announcements to parents on WhatsApp from your school’s own WhatsApp Business number. Parents reply, and the reply lands in BrightCampus.' },
            { icon: <Campaign />, title: 'Announcements', desc: 'Reach the whole school, a grade, a class or one family. Send now or schedule for later, and see how many were delivered and read.' },
            { icon: <AttachFile />, title: 'Messages with files', desc: 'Parents and learners write to staff, and staff to each other, with documents and photos attached. Only the sender and the person who receives a file can open it.' },
            { icon: <Groups />, title: 'Parent-teacher meetings', desc: 'Open meeting slots and let parents book their own time. Reschedule a session and every booking moves with it.' },
        ],
    },
    {
        title: 'The school office',
        items: [
            { icon: <Payments />, title: 'School fees', desc: 'Fee statements per learner, payments recorded against the oldest fees first, and parents see their balance on their phone.' },
            { icon: <HowToReg />, title: 'Online admissions', desc: 'Parents apply on your school’s own page. You review applications in one list.' },
            { icon: <Inventory2 />, title: 'Library and assets', desc: 'Keep track of textbooks, library books and equipment, and who has borrowed what.' },
            { icon: <SummarizeOutlined />, title: 'Staff reports', desc: 'Teachers send weekly reports, concerns and requests to their HOD and the principal, and see when they are dealt with.' },
            { icon: <UploadFile />, title: 'Import from Excel', desc: 'Load learners, parents and staff from a spreadsheet. Every row is checked before anything is saved.' },
            { icon: <LockReset />, title: 'Sign-in help', desc: 'Learners sign in without an email address. When someone forgets a password, the school office gives them a temporary one on the spot.' },
            { icon: <EventRepeat />, title: 'Year end', desc: 'Promote, repeat or release learners in a few clicks, with marks on screen and an undo.' },
        ],
    },
];

/** Real screens from the demo school (made-up people; ID numbers hidden). Width and height are the image files' own. */
export type Screen = { src: string; width: number; height: number; device: 'laptop' | 'tablet' | 'phone'; title: string; desc: string; alt: string };

export const SCREENS: Screen[] = [
    {
        src: '/marketing/screens/principal-performance.png', width: 2560, height: 1600, device: 'laptop',
        title: 'Principals see what stands out',
        desc: 'The term average, who needs support and attendance, compared with last term and last year, with the classes and subjects to look at first.',
        alt: 'The Performance page: average 59,5%, 81 learners needing support, 95,4% attendance, and a list of classes that dropped since last term',
    },
    {
        src: '/marketing/screens/parent-home.png', width: 780, height: 1688, device: 'phone',
        title: 'Parents see each child',
        desc: 'Switch between children, open the report card or progress, and see fees due, on any phone.',
        alt: 'A parent’s phone showing two children, the selected child’s grade, report card and progress buttons, and school fees due',
    },
    {
        src: '/marketing/screens/teacher-register.png', width: 1640, height: 2200, device: 'tablet',
        title: 'Teachers mark the register in seconds',
        desc: 'Everyone starts present. Tap Late or Absent for the few who are not, then save.',
        alt: 'The class register with Present, Late and Absent buttons beside each learner',
    },
    {
        src: '/marketing/screens/messages.png', width: 2560, height: 1600, device: 'laptop',
        title: 'Every conversation in one inbox',
        desc: 'Staff, parents and learners in one place, with filters, search and read receipts. Parents’ WhatsApp replies land here too.',
        alt: 'The Messages page with a list of chats and an open conversation between the principal and a head of department',
    },
];

/** The Communication Centre section: what WhatsApp does for a school, and how it stays the school's own. */
export const COMMUNICATION = {
    points: [
        { icon: <WhatsApp />, title: 'Your number, not ours', desc: 'Each school connects its own WhatsApp Business number. Parents see your school’s name, never a shared BrightCampus number.' },
        { icon: <Forum />, title: 'Replies come back to you', desc: 'When a parent answers on WhatsApp, the reply arrives in the teacher’s BrightCampus inbox, in the same conversation.' },
        { icon: <Campaign />, title: 'App, WhatsApp or both', desc: 'Choose the channel for each message or announcement. Parents not on WhatsApp still get it in the app.' },
        { icon: <EventAvailable />, title: 'Automatic alerts', desc: 'Optionally tell parents on WhatsApp when their child is absent or a new fee is charged.' },
    ],
    trust: [
        'Parents choose to receive WhatsApp updates and can reply STOP at any time',
        'Delivered and read ticks on every message',
        'A monthly message limit you set',
    ],
};

/** The AI tools (Pro) section. Shown only once AI is set up, like the Pro price. */
export const AI_TOOLS = {
    points: [
        { icon: <Article />, title: 'Tests and exam papers', desc: 'A draft paper with its memorandum, in the style of the past papers you choose.' },
        { icon: <MenuBook />, title: 'Lesson plans and worksheets', desc: 'Lesson plans, worksheets and homework on your topic. Edit them, then download them for Word.' },
        { icon: <Quiz />, title: 'Quizzes', desc: 'Multiple-choice questions to check and change before you publish the quiz to learners.' },
        { icon: <Campaign />, title: 'Notices to parents', desc: 'Say what the notice is about and get a first version to edit and send.' },
        { icon: <Forum />, title: 'Ask BrightCampus', desc: 'A chat for staff: ask which learners need help first, how a class is doing, about a topic you teach, or how to do something in the app.' },
    ],
    trust: [
        'Staff check every draft before anyone else sees it',
        'AI does not mark learners, and sees school records only if the principal allows it',
        'Past papers can be uploaded for teachers only',
    ],
    allowance: `Each month a school gets 1 AI draft for every ${PRO_LEARNERS_PER_DRAFT} learners, shared by all staff. A test or exam paper uses ${DRAFTS_PER_ASSESSMENT}, and ${CHAT_QUESTIONS_PER_DRAFT} chat questions use 1. A chat question about documents or school records uses 1.`,
};

export const AUDIENCES = [
    {
        title: 'Principals',
        desc: 'One overview of classes, staff, results and fees. Performance by department, staff reports in one place, year end with undo, and every list downloadable to Excel.',
        image: '/marketing/principal-office.jpg',
        alt: 'A principal reading a class list in her office',
    },
    {
        title: 'Teachers',
        desc: 'Only the classes and subjects you teach. Mark the register, set homework and quizzes, enter marks like a spreadsheet, and message parents in the app or on WhatsApp.',
        image: '/marketing/teacher-register.jpg',
        alt: 'A teacher marking the register beside a laptop',
    },
    {
        title: 'Parents',
        desc: 'Sign in on a phone and see today for each of your children, even at different schools: homework, marks, attendance, reports and fees. Get school updates on WhatsApp if you choose.',
        image: '/marketing/parent-phone.jpg',
        alt: 'A parent checking a school message on a phone',
    },
];

export const WHY = [
    {
        title: 'Made for South African schools',
        desc: 'Four school terms, SA ID numbers, SA-SAMS mark schedules, HODs and departments, rand amounts and dates the way South Africans write them.',
    },
    {
        title: 'Works on any phone',
        desc: 'No app store needed. It runs in the phone’s browser, and installs on the home screen with its own icon so it opens like any other app.',
    },
    {
        title: 'Your school’s own look',
        desc: 'Your logo, name and colours on every screen, and your own web address for admissions and sign-in.',
    },
    {
        title: 'Privacy built in',
        desc: 'Each school’s data is kept apart, people see only what their role allows, and changes are recorded in an audit log. WhatsApp only reaches parents who agreed to it. Made with POPIA in mind.',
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

/** The questions on the website. Pro and AI are mentioned only once they can be bought. */
export function faq(proPrice: string | null) {
    if (!proPrice) return FAQ;
    const [cost, ...rest] = FAQ;
    return [
        { ...cost, a: `R12,50 per learner per month for everything except AI. The optional Pro plan adds AI tools for staff for ${proPrice} more per learner per month. You pay only for active learners: learners who have left are not charged.` },
        ...AI_FAQ,
        ...rest,
    ];
}

const AI_FAQ = [
    {
        q: 'What can the AI tools do?',
        a: `Teachers draft tests, exam papers with a memorandum, lesson plans, worksheets, homework and quizzes, based on the school’s own documents if they choose some. Staff also draft notices to parents and can ask a chat for help, also about their classes’ marks and attendance if the principal turns that on. AI can make mistakes, so staff check every draft. ${AI_TOOLS.allowance}`,
    },
    {
        q: 'Does the AI see our learners’ information?',
        a: 'Only if your principal turns it on. The chat can then look up marks, attendance, homework, behaviour and fee totals, and each staff member gets answers only about what they can already see. Learners’ names are replaced with codes before anything is sent, and ID numbers, contact details and messages are never sent from your records. Otherwise the AI gets only what staff type and the documents they choose, so personal details should be left out of those. The AI is Claude, made by Anthropic, and works outside South Africa. Our privacy notice explains more.',
    },
];

const FAQ = [
    {
        q: 'How much does it cost?',
        a: 'R12,50 per learner per month, with every feature included. You pay only for active learners: learners who have left are not charged. There are no separate plans or feature limits.',
    },
    {
        q: 'Do parents need to download an app?',
        a: 'No. BrightCampus works in any phone’s web browser, with nothing to download from an app store.',
    },
    {
        q: 'How do I put BrightCampus on my phone’s home screen?',
        a: 'Open www.brightcampus.co.za on the phone. On Android, in Chrome, open the menu and tap Install app or Add to Home screen. On an iPhone, in Safari, tap Share and then Add to Home Screen. BrightCampus then opens from its own icon. You still need the internet to see school information.',
    },
    {
        q: 'What if a learner has no email address or forgets the password?',
        a: 'Learners sign in with their ID number, so they do not need an email address. If they forget the password, the school admin, principal or owner gives them a temporary one, and they choose their own the next time they sign in. The office can do the same for parents and teachers.',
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
        q: 'How does WhatsApp work with BrightCampus?',
        a: 'Your school connects its own WhatsApp Business number in a few steps from the WhatsApp page. Teachers and the office then choose to send a message or announcement in the app, on WhatsApp or both. Parents who reply on WhatsApp are answered from BrightCampus. Where WhatsApp charges for messages, Meta bills the school’s own WhatsApp Business account.',
    },
    {
        q: 'Do parents have to use WhatsApp?',
        a: 'No. Parents choose whether to receive WhatsApp updates and can reply STOP at any time. Everything sent on WhatsApp is also available in the app.',
    },
    {
        q: 'Can we manage school fees?',
        a: 'Yes. Set up fees, record payments as they come in (EFT, cash, card or debit order), and each parent sees a statement with their balance and payment reference. Past years stay exactly as they were.',
    },
    {
        q: 'What if a parent has children at two schools?',
        a: 'If both schools use BrightCampus, the parent signs in once and switches between their children and schools.',
    },
    {
        q: 'Can it carry our school’s name and logo?',
        a: 'Yes. Your logo, name and colours appear on every screen, on the sign-in page and on your admissions page.',
    },
];
