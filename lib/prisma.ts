import { PrismaClient } from '@prisma/client';
import { PrismaNeon } from '@prisma/adapter-neon';
import { PrismaPg } from '@prisma/adapter-pg';
import { neonConfig } from '@neondatabase/serverless';
import { Pool } from 'pg';
import ws from 'ws';

neonConfig.webSocketConstructor = ws;

function isNeonUrl(connectionString: string): boolean {
    return connectionString.includes('neon.tech') || connectionString.includes('neon.database');
}

function isLocalDatabase(connectionString: string) {
    return /localhost|127\.0\.0\.1/.test(connectionString) || /sslmode=disable/.test(connectionString);
}

const prismaClientSingleton = (connectionString: string) => {
    if (!connectionString) {
        throw new Error('DATABASE_URL is not set');
    }

    if (isNeonUrl(connectionString)) {
        return new PrismaClient({ adapter: new PrismaNeon({ connectionString }) });
    }

    if (isLocalDatabase(connectionString)) {
        const url = connectionString.replace(/[&?]channel_binding=[^&]*/g, '');
        const pool = new Pool({ connectionString: url });
        return new PrismaClient({ adapter: new PrismaPg(pool) });
    }

    const pool = new Pool({ connectionString });
    return new PrismaClient({ adapter: new PrismaPg(pool) });
};

type PrismaClientSingleton = ReturnType<typeof prismaClientSingleton>;

const globalForPrisma = globalThis as unknown as {
    prisma: PrismaClientSingleton | undefined;
    prismaDatabaseUrl: string | undefined;
};

const connectionString = process.env.DATABASE_URL;

if (
    process.env.NODE_ENV !== 'production' &&
    globalForPrisma.prisma &&
    globalForPrisma.prismaDatabaseUrl !== connectionString
) {
    void globalForPrisma.prisma.$disconnect();
    globalForPrisma.prisma = undefined;
}

/**
 * Create the client on first use rather than at import time, so `next build` can collect
 * page data for API routes without a database (e.g. preview builds with no DATABASE_URL).
 */
function getPrisma(): PrismaClientSingleton {
    if (!globalForPrisma.prisma) {
        globalForPrisma.prisma = prismaClientSingleton(connectionString ?? '');
        globalForPrisma.prismaDatabaseUrl = connectionString;
    }
    return globalForPrisma.prisma;
}

export const prisma = new Proxy({} as PrismaClientSingleton, {
    get(_target, prop) {
        const client = getPrisma();
        const value = Reflect.get(client, prop, client);
        return typeof value === 'function' ? value.bind(client) : value;
    },
});
