import { createHash, randomUUID } from 'crypto';
import { prisma } from './prisma';
import { checkFileLink, fileUrlFor, isMessagePath, isUploadedFileUrl, schoolOfPath, uploadedPath } from './uploads';

/**
 * Files attached to messages. Unlike other uploads they are private to the conversation:
 * the storage path carries a mark of who uploaded the file, so nobody else can attach it to
 * a message of their own, and only the sender and recipient of a message with it may open it.
 */

function ownerMark(userId: string): string {
    return createHash('sha256').update(userId).digest('hex').slice(0, 32);
}

/** The random folder of a new message file, marked with its uploader. */
export function messageFileFolder(userId: string): string {
    return `${ownerMark(userId)}-${randomUUID()}`;
}

/** A link a person may attach to a message: a web address, or a message file they uploaded themselves. */
export function checkMessageAttachment(raw: unknown, schoolId: string, userId: string): ReturnType<typeof checkFileLink> {
    const url = typeof raw === 'string' ? raw.trim() : '';
    if (!isUploadedFileUrl(url)) return checkFileLink(url, schoolId);

    const path = uploadedPath(url);
    if (!path || !isMessagePath(path)) return { ok: false, error: 'Invalid file link' };
    if (schoolOfPath(path) !== schoolId) return { ok: false, error: 'That file belongs to another school' };
    if (!path.split('/')[3].startsWith(`${ownerMark(userId)}-`)) return { ok: false, error: 'You can only attach files you uploaded' };
    // Stored in one spelling, because canOpenMessageFile looks the file up by its exact link.
    return { ok: true, url: fileUrlFor(path) };
}

/** Whether this person sent or received a message with this file. */
export async function canOpenMessageFile(schoolId: string, userId: string, pathname: string): Promise<boolean> {
    const message = await prisma.message.findFirst({
        where: {
            schoolId,
            OR: [{ senderId: userId }, { recipientId: userId }],
            attachments: { array_contains: [{ url: fileUrlFor(pathname) }] },
        },
        select: { id: true },
    });
    return message !== null;
}
