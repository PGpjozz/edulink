import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { prisma } from "./prisma";
import bcrypt from "bcryptjs";
import { getNextAuthSecret } from "./env";
import { verifyImpersonationToken } from "./impersonation-token";
import { checkRateLimit, clearRateLimit, refundRateLimit } from "./rate-limit";
import { signInCandidates } from "./sign-in-id";
import { parentSchoolIds } from "./parent-links";
import {
    type DashboardRole,
    defaultDashboardRole,
    resolveAvailableDashboards,
} from "./dashboard-roles";

/** Wrong passwords allowed from one IP address in 15 minutes, for everyone behind it together. */
const WRONG_PASSWORDS_PER_IP = 200;

async function authorizeImpersonation(impersonationToken: string) {
    const parsed = verifyImpersonationToken(impersonationToken);
    if (!parsed) throw new Error("Invalid or expired impersonation link");

    const provider = await prisma.user.findUnique({
        where: { id: parsed.providerUserId },
        select: { id: true, role: true, isActive: true },
    });
    if (!provider?.isActive || provider.role !== 'PROVIDER') {
        throw new Error("Invalid impersonation session");
    }

    const user = await prisma.user.findUnique({
        where: { id: parsed.targetUserId },
        select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            schoolId: true,
            isActive: true,
            mustChangePassword: true,
            permissions: true,
            teacherProfile: { select: { id: true } },
            departmentsLed: { select: { id: true } },
            school: { select: { isActive: true, name: true } },
        },
    });

    if (!user || !user.isActive || user.role === 'PROVIDER') {
        throw new Error("Cannot impersonate this user");
    }

    return {
        id: user.id,
        name: `${user.firstName} ${user.lastName}`,
        email: user.email || '',
        role: user.role,
        schoolId: user.schoolId,
        mustChangePassword: user.mustChangePassword,
        hasTeacherProfile: !!user.teacherProfile,
        permissions: user.permissions ?? [],
        impersonatedBy: provider.id,
    };
}

async function loadRoleContext(userId: string) {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
            role: true,
            schoolId: true,
            mustChangePassword: true,
            permissions: true,
            teacherProfile: { select: { id: true } },
            departmentsLed: { select: { id: true } },
        },
    });

    if (!user) return null;

    const primaryRole = user.role;
    const hasTeacherProfile = Boolean(user.teacherProfile);
    const availableRoles = resolveAvailableDashboards({
        primaryRole,
        hasTeacherProfile,
        leadsDepartment: user.departmentsLed.length > 0,
    });
    const activeRole = defaultDashboardRole(primaryRole, availableRoles);

    return {
        primaryRole,
        activeRole,
        availableRoles,
        schoolId: user.schoolId,
        mustChangePassword: user.mustChangePassword,
        hasTeacherProfile,
        permissions: user.permissions ?? [],
    };
}

export const authOptions: NextAuthOptions = {
    providers: [
        CredentialsProvider({
            name: "Credentials",
            credentials: {
                identifier: { label: "Email or ID Number", type: "text" },
                password: { label: "Password", type: "password" },
                impersonationToken: { label: "Impersonation Token", type: "text" },
            },
            async authorize(credentials, req) {
                if (credentials?.impersonationToken) {
                    return authorizeImpersonation(credentials.impersonationToken);
                }

                if (!credentials?.identifier || !credentials?.password) {
                    throw new Error("Missing credentials");
                }

                const { password } = credentials;
                const normalizedIdentifier = credentials.identifier.trim();

                // An email, or whatever the person signs in with instead (ID, learner number, cellphone).
                const isEmail = normalizedIdentifier.includes('@');
                const names = isEmail ? [] : signInCandidates(normalizedIdentifier);

                // Slow down password guessing: per account, and per client IP. A whole school can share one
                // IP address, so correct passwords are not counted and the limit per IP is far above one class.
                const headers = (req?.headers ?? {}) as Record<string, string | string[] | undefined>;
                const forwarded = headers['x-forwarded-for'];
                const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0].trim()
                    || (headers['x-real-ip'] as string | undefined)
                    || 'unknown';
                const windowMs = 15 * 60 * 1000;
                const accountKey = `login:id:${(names.at(-1) ?? normalizedIdentifier).toLowerCase()}`;
                const ipKey = `login:ip:${ip}`;
                const byAccount = checkRateLimit(accountKey, 10, windowMs);
                const byIp = checkRateLimit(ipKey, WRONG_PASSWORDS_PER_IP, windowMs);
                if (!byAccount.allowed || !byIp.allowed) {
                    throw new Error("Too many sign-in attempts. Please wait 15 minutes and try again.");
                }

                const matches = await prisma.user.findMany({
                    where: isEmail
                        ? { email: { equals: normalizedIdentifier, mode: 'insensitive' } }
                        : { idNumber: { in: names } },
                    select: {
                        id: true,
                        email: true,
                        firstName: true,
                        lastName: true,
                        password: true,
                        role: true,
                        schoolId: true,
                        isActive: true,
                        mustChangePassword: true,
                        permissions: true,
                        teacherProfile: { select: { id: true } },
                        departmentsLed: { select: { id: true } },
                        idNumber: true,
                        school: { select: { isActive: true, name: true } },
                    }
                });
                // The most exact match first.
                const user = isEmail ? matches[0] : names.map((n) => matches.find((m) => m.idNumber === n)).find(Boolean);

                if (!user || !user.isActive || !user.password) {
                    throw new Error("Invalid credentials");
                }

                if (user.schoolId && user.school && !user.school.isActive) {
                    throw new Error("School account is inactive. Contact your administrator.");
                }

                // Exactly as typed first; then without spaces at the ends, which phones and copy-paste add.
                let passwordMatch = await bcrypt.compare(password, user.password);
                if (!passwordMatch && password.trim() !== password && password.trim()) {
                    passwordMatch = await bcrypt.compare(password.trim(), user.password);
                }
                if (!passwordMatch) {
                    throw new Error("Invalid credentials");
                }
                clearRateLimit(accountKey);
                refundRateLimit(ipKey);

                return {
                    id: user.id,
                    name: `${user.firstName} ${user.lastName}`,
                    email: user.email || '',
                    role: user.role,
                    schoolId: user.schoolId,
                    mustChangePassword: user.mustChangePassword,
                    hasTeacherProfile: !!user.teacherProfile,
                    permissions: user.permissions ?? [],
                };
            }
        })
    ],
    callbacks: {
        async jwt({ token, user, trigger, session }) {
            if (user?.id) {
                const ctx = await loadRoleContext(user.id);
                if (ctx) {
                    token.primaryRole = ctx.primaryRole;
                    token.activeRole = ctx.activeRole;
                    token.availableRoles = ctx.availableRoles;
                    token.role = ctx.primaryRole;
                    token.schoolId = ctx.schoolId;
                    token.mustChangePassword = ctx.mustChangePassword;
                    token.hasTeacherProfile = ctx.hasTeacherProfile;
                    token.permissions = ctx.permissions;
                }
                token.id = user.id;
                if ((user as { impersonatedBy?: string }).impersonatedBy) {
                    token.impersonatedBy = (user as { impersonatedBy?: string }).impersonatedBy;
                }
            } else if (!token.availableRoles && token.id) {
                const ctx = await loadRoleContext(token.id as string);
                if (ctx) {
                    token.primaryRole = ctx.primaryRole;
                    token.activeRole = token.activeRole ?? ctx.activeRole;
                    token.availableRoles = ctx.availableRoles;
                    token.role = ctx.primaryRole;
                    token.hasTeacherProfile = ctx.hasTeacherProfile;
                    token.permissions = ctx.permissions;
                }
            }

            // After a password change the page asks for a fresh session. Read the flag from the
            // database, never from the browser, so it can't be used to skip the change.
            if (trigger === 'update' && token.id) {
                const current = await prisma.user.findUnique({
                    where: { id: token.id as string },
                    select: { mustChangePassword: true },
                });
                if (current) token.mustChangePassword = current.mustChangePassword;
            }

            // A parent with children at more than one school switches between those schools.
            if (trigger === 'update' && typeof session?.schoolId === 'string' && token.id && token.primaryRole === 'PARENT') {
                const allowed = await parentSchoolIds(token.id as string);
                if (allowed.includes(session.schoolId)) {
                    const school = await prisma.school.findUnique({ where: { id: session.schoolId }, select: { isActive: true } });
                    if (school?.isActive) token.schoolId = session.schoolId;
                }
            }

            if (trigger === 'update' && session?.activeRole) {
                const requested = session.activeRole as DashboardRole;
                const available = (token.availableRoles as DashboardRole[]) ?? [];
                if (available.includes(requested)) {
                    token.activeRole = requested;
                }
            }

            return token;
        },
        async session({ session, token }) {
            if (session.user) {
                session.user.id = token.id as string;
                session.user.primaryRole = (token.primaryRole as string) ?? (token.role as string);
                session.user.activeRole = (token.activeRole as string) ?? session.user.primaryRole;
                session.user.availableRoles = (token.availableRoles as string[]) ?? [session.user.primaryRole];
                session.user.role = session.user.primaryRole;
                session.user.schoolId = token.schoolId as string | null;
                session.user.mustChangePassword = Boolean(token.mustChangePassword);
                session.user.hasTeacherProfile = Boolean(token.hasTeacherProfile);
                session.user.permissions = (token.permissions as string[]) ?? [];
                session.user.impersonatedBy = token.impersonatedBy as string | undefined;
            }
            return session;
        }
    },
    pages: {
        signIn: '/auth/signin',
        error: '/auth/error',
    },
    session: {
        strategy: "jwt",
    },
    secret: getNextAuthSecret(),
};
