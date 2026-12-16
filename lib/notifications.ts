import { prisma } from '@/lib/prisma';
import type { NotificationType } from '@prisma/client';

export interface CreateNotificationInput {
    userId: string;
    title: string;
    message: string;
    type: NotificationType;
    link?: string | null;
}

export async function createNotification(input: CreateNotificationInput) {
    return prisma.notification.create({
        data: {
            userId: input.userId,
            title: input.title,
            message: input.message,
            type: input.type,
            link: input.link ?? null,
        },
    });
}

export async function createNotifications(inputs: CreateNotificationInput[]) {
    if (inputs.length === 0) return { count: 0 };
    return prisma.notification.createMany({ data: inputs });
}
