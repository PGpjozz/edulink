import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { Box, Container, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { BRAND } from '@/lib/branding';
import { LEGAL, TERMS_PUBLISHED } from '@/lib/legal';
import { CHAT_COST_TEXT, DRAFTS_PER_ASSESSMENT, PRICE_PER_LEARNER, PRO_LEARNERS_PER_DRAFT, PRO_PRICE_PER_LEARNER } from '@/lib/provider-pricing';
import { SUSPENSION_DAYS, SUSPENSION_NOTICE_DAYS, TRIAL_DAYS } from '@/lib/subscription';
import BrandLogo from '@/app/components/BrandLogo';

export const metadata = {
    title: `Terms of Use — ${BRAND.name}`,
};

const rand = (n: number) => `R${n.toFixed(2).replace('.', ',')}`;

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <Box component="section" sx={{ mb: 4 }}>
            <Typography variant="h6" component="h2" fontWeight="bold" gutterBottom>{title}</Typography>
            {children}
        </Box>
    );
}

function P({ children }: { children: ReactNode }) {
    return <Typography sx={{ mb: 2 }}>{children}</Typography>;
}

function List({ items }: { items: ReactNode[] }) {
    return (
        <Box component="ul" sx={{ pl: 3, mt: 0, mb: 2 }}>
            {items.map((item, i) => <Typography component="li" key={i} sx={{ mb: 0.75 }}>{item}</Typography>)}
        </Box>
    );
}

function SimpleTable({ head, rows }: { head: string[]; rows: string[][] }) {
    return (
        <TableContainer sx={{ mb: 2 }}>
            <Table size="small">
                <TableHead>
                    <TableRow>{head.map((h) => <TableCell key={h} sx={{ fontWeight: 700 }}>{h}</TableCell>)}</TableRow>
                </TableHead>
                <TableBody>
                    {rows.map((row) => (
                        <TableRow key={row[0]}>{row.map((cell, i) => <TableCell key={i}>{cell}</TableCell>)}</TableRow>
                    ))}
                </TableBody>
            </Table>
        </TableContainer>
    );
}

export default function TermsPage() {
    if (!TERMS_PUBLISHED) notFound();
    const email = <a href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</a>;

    return (
        <Container maxWidth="md" sx={{ py: 6 }}>
            <Paper sx={{ p: { xs: 3, md: 5 }, borderRadius: 3 }}>
                <Box mb={3}>
                    <BrandLogo variant="full" height={48} />
                </Box>
                <Typography variant="h4" component="h1" fontWeight="bold" gutterBottom>Terms of Use</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 4 }}>
                    Apply from {LEGAL.effectiveDate}
                </Typography>

                <Section title="1. Who these terms are for">
                    <P>These terms cover the {BRAND.name} website and app. They apply to two groups:</P>
                    <List items={[
                        <><strong>Schools.</strong> The agreement for the service is between {BRAND.name} and the school. The person who accepts it confirms that they may sign for the school. At a public school, that means the governing body has approved it.</>,
                        <><strong>People who sign in through a school:</strong> staff, parents, guardians and learners. Sections 3 and 10 apply to you. You pay {BRAND.name} nothing. Your school decides who gets an account and what each person can see.</>,
                    ]} />
                    <P>A learner under 18 uses {BRAND.name} through their school, under the school’s rules. These terms do not ask a learner to take on any payment or legal liability.</P>
                </Section>

                <Section title="2. Who we are">
                    <P>{BRAND.name} is run by {LEGAL.legalName} ({LEGAL.businessType}). In these terms “we” and “us” mean this business.</P>
                    <List items={[
                        <>Registration number: {LEGAL.registrationNumber}</>,
                        <>Place of registration: {LEGAL.placeOfRegistration}</>,
                        <>Directors or owners: {LEGAL.directors}</>,
                        <>Physical address, also for legal documents: {LEGAL.address}</>,
                        <>Phone: {LEGAL.phone}</>,
                        <>Email: {email}</>,
                        <>Website: https://www.brightcampus.co.za</>,
                    ]} />
                </Section>

                <Section title="3. Accounts and signing in">
                    <List items={[
                        'Give correct details and keep them up to date.',
                        'Keep your password to yourself. If you were given a first password, change it when you first sign in.',
                        'Sign out on shared phones and computers.',
                        'Tell your school at once if you think someone else has used your account.',
                        'The school must remove access for staff, parents and learners who leave.',
                    ]} />
                </Section>

                <Section title="4. What the school gets and what it costs">
                    <P>{BRAND.name} helps a school manage learners, classes, attendance, homework, marks, reports, admissions, fee records and messages to parents.</P>
                    <SimpleTable
                        head={['Plan', 'Price per active learner, per month', 'What it covers']}
                        rows={[
                            [BRAND.name, rand(PRICE_PER_LEARNER), 'Every feature except AI'],
                            ['Pro (optional)', `${rand(PRO_PRICE_PER_LEARNER)} extra`, `AI drafts of quizzes, tests, exam papers, lesson plans, worksheets, homework and notices, and an AI chat for staff: each month, one draft for every ${PRO_LEARNERS_PER_DRAFT} active learners. A test or exam paper counts as ${DRAFTS_PER_ASSESSMENT} drafts. ${CHAT_COST_TEXT}`],
                        ]}
                    />
                    <List items={[
                        'An active learner is a learner whose account is active on the day we make the invoice. Learners who have left or been deactivated are not charged.',
                        `If we agreed a flat monthly fee with a school in writing, that fee replaces the ${rand(PRICE_PER_LEARNER)} price.`,
                        LEGAL.vatRegistered ? 'Prices include VAT.' : 'We are not registered for VAT, so no VAT is added.',
                        'WhatsApp messages may cost extra. See section 8.',
                    ]} />
                </Section>

                <Section title="5. Free trial and invoices">
                    <List items={[
                        `A new school gets a free trial of ${TRIAL_DAYS} days, or longer if we agree to it in writing. The school can stop during the trial and owes nothing.`,
                        'After the trial we invoice once per calendar month, for that month. We email the invoice and show it on the school’s Subscription page.',
                        'The first invoice after the trial is for the full calendar month in which the trial ends.',
                        'If we offer a free first month of Pro, we charge for Pro from the first invoice after that month ends. The school can cancel Pro before then and pay nothing for it.',
                    ]} />
                </Section>

                <Section title="6. Paying and late payment">
                    <List items={[
                        `Invoices are due within ${SUSPENSION_DAYS} days of the invoice date. Schools pay by EFT, or online through PayFast where we offer it. We do not see or store card details.`,
                        'If an invoice looks wrong, tell us before the due date. We will not suspend the school over an amount it disputes in good faith while we sort it out.',
                        <><strong>If an invoice is still unpaid {SUSPENSION_DAYS} days after its date, we may suspend the school. While a school is suspended, its staff, parents and learners cannot sign in.</strong> We will email the school at least {SUSPENSION_NOTICE_DAYS} days before we suspend it.</>,
                        'Suspension does not delete any information. The school can still ask us for a copy of its records. We restore access once the overdue amount is paid.',
                        `School fees are between parents and the school. ${BRAND.name} keeps the fee records. It does not collect or hold school fees.`,
                    ]} />
                </Section>

                <Section title="7. Personal information">
                    <P>This section is the written contract between the school (the responsible party) and {BRAND.name} (the operator) that the Protection of Personal Information Act (POPIA) requires. Our <a href="/privacy">privacy policy</a> explains what we collect.</P>
                    <P><strong>The school will:</strong></P>
                    <List items={[
                        'have a lawful reason to load each person’s information, including the consent of a parent or guardian for a child where POPIA requires it',
                        `tell parents, learners and staff that it uses ${BRAND.name}`,
                        'load only what it needs, and keep it correct',
                        'answer requests from people who want to see, correct or delete their information. We will help.',
                    ]} />
                    <P><strong>{BRAND.name} will:</strong></P>
                    <List items={[
                        'use the information only to provide the service, on the school’s instructions, or where the law requires it',
                        'keep it confidential, and never sell it or use it for advertising',
                        'protect it with reasonable technical and organisational measures, including hashed passwords, access based on each person’s role, separation between schools and a log of sensitive actions',
                        'tell the school immediately if there are reasonable grounds to believe that someone unauthorised has accessed or obtained its information, and give the school what it needs to notify the Information Regulator and the people affected',
                        'open a school’s account only to set it up, give support, fix a problem or keep the service safe',
                    ]} />
                    <P><strong>Where the information is kept. {BRAND.name} stores its database and runs its app on servers in the United States of America.</strong> The school agrees to this and to our use of the providers below. We will have written terms with each of our providers that protect the information, and we stay responsible to the school for their work. We will give schools at least 30 days’ notice before we add or replace a provider that handles school information.</P>
                    <SimpleTable
                        head={['Provider', `What it does for ${BRAND.name}`, 'When it is used']}
                        rows={[
                            ['Vercel', 'Runs the app and stores uploaded files', 'Always'],
                            ['Neon', 'Stores the database', 'Always'],
                            ['Resend', 'Sends emails', 'Always'],
                            ['PayFast', 'Processes subscription payments', 'When a school pays online'],
                            ['Anthropic', 'Writes AI drafts and answers the AI chat', 'Only on Pro, when a staff member asks'],
                        ]}
                    />
                </Section>

                <Section title="8. WhatsApp">
                    <List items={[
                        'WhatsApp is optional. The school connects its own WhatsApp Business number and must follow Meta’s terms for it.',
                        'Meta bills the school directly for any WhatsApp message charges. They are not part of our price.',
                        'The school may send WhatsApp updates only to parents who agreed to them. A parent can reply STOP at any time.',
                        'We cannot promise that WhatsApp delivers a message. Do not use it as the only way to send urgent or safety messages.',
                    ]} />
                </Section>

                <Section title="9. AI on the Pro plan">
                    <List items={[
                        <>AI drafts and answers can contain mistakes, also in memorandums and mark allocations. <strong>A staff member must check and correct every draft before learners or parents see it, and check an AI answer before acting on it.</strong></>,
                        'AI does not mark learners or make decisions about them.',
                        <><strong>The AI chat can look up the school’s records only if the principal or owner turns this on, and they can turn it off again.</strong> By turning it on, the school instructs us to send the records a question needs to Anthropic, outside South Africa. We replace learners’ names with codes first, but the records are still personal information, and a name that is misspelled or is also an everyday word may be sent as typed.</>,
                        'Staff must not select documents that contain personal information about learners or parents, or type it into a request for a draft.',
                        <><strong>Staff may upload past papers, textbook pages and other documents, or use them with AI, only if the school has the right or the permission to do so.</strong> Textbooks are usually protected by copyright. The school is responsible for getting any permission it needs.</>,
                        'As far as the law allows, the school may use, change and share its AI drafts for its own work. We do not claim any rights in them. The school must check that a draft does not copy someone else’s work too closely.',
                        'The privacy policy explains what we send to Anthropic and how long it is kept.',
                    ]} />
                </Section>

                <Section title={`10. Using ${BRAND.name} fairly`}>
                    <P>Everyone who uses {BRAND.name} must not:</P>
                    <List items={[
                        'bully, threaten, harass or discriminate against anyone',
                        'upload anything unlawful, harmful to children, or that they have no right to share',
                        'look at, copy or share information they are not meant to see',
                        'use another person’s account or pretend to be someone else',
                        'try to break, overload or get around the security of the service',
                        'copy, resell or rebuild the service',
                    ]} />
                    <P>We may remove content or block an account that breaks these rules. We will tell the school why, unless the law prevents it. Where the harm is not urgent, we will first ask the school to deal with it.</P>
                    <P>If you believe something on {BRAND.name} uses your work without permission, email {email} and tell us what it is and where you saw it.</P>
                </Section>

                <Section title="11. Who owns what">
                    <List items={[
                        'The school and its users keep all rights in the information, documents and logos they add. They allow us to store, show and process them only to provide the service.',
                        `We keep all rights in the ${BRAND.name} software, name and design. While the school’s agreement runs, its users may use them for the school’s own work.`,
                        `We may use suggestions to improve ${BRAND.name} without paying for them. We will not name a school in our marketing without its written permission.`,
                    ]} />
                </Section>

                <Section title="12. Availability, support and records">
                    <List items={[
                        `We work to keep ${BRAND.name} available, but we do not promise that it will never be interrupted. Maintenance, power cuts, network faults and our providers can all affect it.`,
                        'We will tell schools in advance about planned maintenance that may interrupt the school day.',
                        <>Email {email} for help. We aim to reply within 1 school day.</>,
                        <><strong>The school should keep its own copies of important records, such as mark schedules and class lists.</strong> Staff can download the main lists from the app.</>,
                    ]} />
                </Section>

                <Section title="13. Responsibility for loss">
                    <P><strong>Please read this section carefully. It limits what a school can claim from us.</strong></P>
                    <List items={[
                        <strong key="a">We are not responsible for loss caused by wrong information the school or its users enter, by a shared password, or by services we do not control, such as WhatsApp or an internet connection.</strong>,
                        <strong key="b">We are not liable for indirect loss, such as lost income or lost opportunity.</strong>,
                        <strong key="c">The most a school can claim from us for all events in any 12 months is the amount it paid us in the 12 months before the first event.</strong>,
                        <strong key="d">If someone claims against us because the school loaded information unlawfully or broke these terms, the school will cover our reasonable, proven loss.</strong>,
                    ]} />
                    <P>Nothing in these terms limits liability for gross negligence, fraud or deliberate wrongdoing, or takes away any right that the Consumer Protection Act, POPIA or another law gives and does not allow us to limit. This section does not limit the rights of parents, learners or staff.</P>
                </Section>

                <Section title="14. Ending the agreement">
                    <List items={[
                        'The agreement runs from month to month. There is no minimum period.',
                        'The school can end it at any time by emailing us 30 days’ notice. It pays for the service up to the end of the notice period.',
                        'We can end it by giving the school 90 days’ written notice, so that it has time to move.',
                        'Either side can end it if the other seriously breaks these terms and does not fix it within 20 business days of a written request.',
                        'A school can turn off Pro at any time by emailing us. Pro then falls off the next invoice.',
                    ]} />
                </Section>

                <Section title="15. What happens to the school’s information">
                    <List items={[
                        'For 60 days after the agreement ends, the school can ask us for a copy of its records in a common format such as Excel or CSV. We do not charge for this, even if the school still owes us money.',
                        'After that we delete the school’s information within 30 days, unless the law requires us to keep it. Copies in backups are removed as the backups expire.',
                        'We will confirm the deletion in writing if the school asks.',
                        'The school must keep the records that education law requires it to keep.',
                    ]} />
                </Section>

                <Section title="16. Changes to prices and terms">
                    <List items={[
                        'We will email schools at least 60 days before a price increase and at least 30 days before an important change to these terms.',
                        'A school that does not agree can end the agreement before the change starts, at the old price and on the old terms.',
                        'We may make a change sooner if the law or an urgent security problem requires it.',
                        'The date at the top shows which terms apply. We will give any earlier version on request.',
                    ]} />
                </Section>

                <Section title="17. Complaints and disputes">
                    <List items={[
                        <>Email {email} first. We will try to solve the problem within 15 business days.</>,
                        'If we cannot, either side may ask for mediation by a mediator we both accept, and we share the cost.',
                        'Either side may still go to a South African court, or to any regulator or ombud that has the power to help. Complaints about personal information can go to the Information Regulator.',
                        'South African law applies to these terms.',
                    ]} />
                </Section>

                <Section title="18. General">
                    <List items={[
                        'These terms, the privacy policy and any written price agreement with a school are the whole agreement. If they conflict, the written price agreement decides the price.',
                        'If a court finds that one part is not valid, the rest still applies.',
                        'If we do not enforce a term once, we can still enforce it later.',
                        'Neither side is responsible for a delay caused by something outside its reasonable control. This does not excuse payment.',
                        `We may transfer the agreement to a new owner of ${BRAND.name} if that owner accepts these terms. We will tell the school first.`,
                        <>Notices to a school go to the contact email on its account. Notices to us go to {email}.</>,
                    ]} />
                </Section>

                <Typography variant="body2" color="text.secondary">
                    <a href="/auth/signin">Back to sign in</a>
                </Typography>
            </Paper>
        </Container>
    );
}
