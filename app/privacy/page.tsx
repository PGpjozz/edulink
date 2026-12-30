import { Container, Typography, Box, Paper } from '@mui/material';
import { BRAND } from '@/lib/branding';
import BrandLogo from '@/app/components/BrandLogo';

export const metadata = {
    title: `Privacy Policy — ${BRAND.name}`,
};

export default function PrivacyPage() {
    return (
        <Container maxWidth="md" sx={{ py: 6 }}>
            <Paper sx={{ p: { xs: 3, md: 5 }, borderRadius: 3 }}>
                <Box mb={3}>
                    <BrandLogo variant="full" height={48} />
                </Box>
                <Typography variant="h4" fontWeight="bold" gutterBottom>
                    Privacy Policy (POPIA)
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                    {BRAND.name} — {BRAND.tagline}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 4 }}>
                    Version 2026-01 · Last updated December 2026
                </Typography>

                <Box component="section" sx={{ mb: 4 }}>
                    <Typography variant="h6" fontWeight="bold" gutterBottom>1. Who we are</Typography>
                    <Typography paragraph>
                        {BRAND.name} is a school management platform. Each school using {BRAND.name} is the responsible party
                        for learner and parent personal information. {BRAND.name} (the platform operator) processes data
                        on behalf of schools as a service provider under the Protection of Personal Information Act (POPIA).
                    </Typography>
                </Box>

                <Box component="section" sx={{ mb: 4 }}>
                    <Typography variant="h6" fontWeight="bold" gutterBottom>2. What we collect</Typography>
                    <Typography component="ul" sx={{ pl: 3 }}>
                        <li>Name, email, phone number, and role (staff, parent, learner)</li>
                        <li>South African ID or passport number (learners only, for secure sign-in)</li>
                        <li>Academic records: grades, attendance, homework, behaviour, assessments</li>
                        <li>Messages between parents and school staff</li>
                        <li>Billing and payment references (processed via PayFast)</li>
                    </Typography>
                </Box>

                <Box component="section" sx={{ mb: 4 }}>
                    <Typography variant="h6" fontWeight="bold" gutterBottom>3. How we use data</Typography>
                    <Typography paragraph>
                        Data is used solely to deliver school administration services: teaching, reporting,
                        communication, and fee collection. We do not sell personal information. Schools may not
                        use learner data for purposes unrelated to education without appropriate consent.
                    </Typography>
                </Box>

                <Box component="section" sx={{ mb: 4 }}>
                    <Typography variant="h6" fontWeight="bold" gutterBottom>4. AI features</Typography>
                    <Typography paragraph>
                        Schools on {BRAND.name} Pro can use AI to draft quizzes, tests, exam papers, lesson plans, worksheets, homework and school
                        notices, and staff can ask an AI chat for help with a lesson topic, with the app or, if the principal turns this on, about the school&apos;s records. It runs only when a staff member asks, and they check a draft before anyone else sees it. AI does not mark learners or make decisions
                        about them.
                    </Typography>
                    <Typography paragraph>
                        The AI is Claude, provided by Anthropic, which processes the request for us outside South Africa.
                        We send the subject, grade, the topic the teacher types and any lesson documents, past papers or textbook pages the teacher selects. For a notice we send what the
                        staff member types about it. For the chat we send their role, the subject and documents they choose, and the messages in that chat.
                        We do not send ID numbers, contact details or messages from school records. Staff should not
                        select documents that contain personal information about learners or parents.
                    </Typography>
                    <Typography paragraph>
                        The chat can look up school records only if the school&apos;s principal or owner turns this on, and they can turn it off again.
                        It then looks up what a question needs, and only what the person asking may already see: marks, attendance, homework handed in,
                        merits and demerits, and total fees per grade. We replace learners&apos; names with codes before sending this, and
                        put the names back in the answer on our own servers. We also replace learners&apos; names that staff type in the chat, but a name that is
                        misspelled, or is also an everyday word, may be sent as typed. The records sent are still personal information, because
                        we can link the codes to learners. While this is off, no school records are sent to the AI.
                    </Typography>
                    <Typography paragraph>
                        Under its commercial terms, Anthropic does not train its AI models on this content. It deletes the
                        content within 30 days, unless its safety systems flag it or the law requires it to be kept longer.
                        We keep a record of which staff member used AI and when, but not what they asked for or the chat itself.
                    </Typography>
                </Box>

                <Box component="section" sx={{ mb: 4 }}>
                    <Typography variant="h6" fontWeight="bold" gutterBottom>5. Security</Typography>
                    <Typography paragraph>
                        Passwords are hashed. Access is role-based and scoped per school. Audit logs record
                        sensitive actions. Production deployments require strong secrets, PayFast for payments,
                        and verified email for account recovery.
                    </Typography>
                    <Typography paragraph>
                        {BRAND.name} stores its database and runs its app on servers in the United States of America, using
                        Neon and Vercel. Resend sends our emails.
                    </Typography>
                </Box>

                <Box component="section" sx={{ mb: 4 }}>
                    <Typography variant="h6" fontWeight="bold" gutterBottom>6. Your rights</Typography>
                    <Typography paragraph>
                        Under POPIA you may request access to, correction of, or deletion of your personal information.
                        Signed-in users can download a copy of their account data from{' '}
                        <code>/api/user/data-export</code> while logged in.
                        Contact your school administrator for full academic record requests.
                    </Typography>
                </Box>

                <Box component="section" sx={{ mb: 4 }}>
                    <Typography variant="h6" fontWeight="bold" gutterBottom>7. Retention</Typography>
                    <Typography paragraph>
                        Schools determine retention periods for academic records in line with departmental requirements.
                        When a school leaves {BRAND.name}, data export can be arranged before account closure.
                    </Typography>
                </Box>

                <Typography variant="body2" color="text.secondary">
                    <a href="/auth/signin">Back to sign in</a>
                </Typography>
            </Paper>
        </Container>
    );
}
