/** Turns a school's uploaded lesson documents into text or PDFs that Claude can read. */

import { Readable } from 'node:stream';
import JSZip from 'jszip';
import { get } from '@vercel/blob';
import { fileExtension, MAX_UPLOAD_BYTES } from './uploads';
import { lessonDocumentPath } from './ai-quiz-input';

export type AiDocument = { title: string } & ({ kind: 'pdf'; base64: string } | { kind: 'text'; text: string });

/** A small zip can unpack to something huge, so stop reading at this size. */
const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;

export class UnreadableDocumentError extends Error {}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(s: string): string {
    return s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (whole, hex, dec, name) => {
        if (name) return ENTITIES[name.toLowerCase()];
        const code = hex ? parseInt(hex, 16) : Number(dec);
        return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    });
}

/** Text of a Word (w:) or PowerPoint (a:) XML part, one line per paragraph. */
function xmlText(xml: string, ns: 'w' | 'a'): string {
    const token = new RegExp(`<${ns}:t(?:\\s[^>]*)?>([^<]*)</${ns}:t>|<${ns}:(tab|br)(?:\\s[^>]*)?/>|</${ns}:p>`, 'g');
    let out = '';
    for (const m of xml.matchAll(token)) {
        if (m[1] !== undefined) out += decodeXml(m[1]);
        else if (m[2]) out += m[2] === 'tab' ? '\t' : '\n';
        else out += '\n';
    }
    return out.replace(/\n{3,}/g, '\n\n').trim();
}

export async function officeText(data: Uint8Array, ext: 'docx' | 'pptx'): Promise<string> {
    const zip = await JSZip.loadAsync(data);
    let unpacked = 0;
    const read = async (name: string) => {
        const chunks: Buffer[] = [];
        for await (const chunk of new Readable().wrap(zip.file(name)!.nodeStream())) {
            const part = chunk as Buffer;
            unpacked += part.length;
            if (unpacked > MAX_UNPACKED_BYTES) throw new UnreadableDocumentError('too big when unpacked');
            chunks.push(part);
        }
        return Buffer.concat(chunks).toString('utf8');
    };

    if (ext === 'docx') return zip.file('word/document.xml') ? xmlText(await read('word/document.xml'), 'w') : '';

    const slides = Object.keys(zip.files)
        .map((name) => ({ name, number: Number(/^ppt\/slides\/slide(\d+)\.xml$/.exec(name)?.[1]) }))
        .filter((s) => s.number)
        .sort((a, b) => a.number - b.number);
    const texts: string[] = [];
    for (const slide of slides) texts.push(xmlText(await read(slide.name), 'a'));
    return texts.filter(Boolean).join('\n\n');
}

export async function toAiDocument(title: string, ext: string, data: Buffer): Promise<AiDocument> {
    if (ext === 'pdf') return { title, kind: 'pdf', base64: data.toString('base64') };
    let text = '';
    try {
        text = ext === 'docx' || ext === 'pptx' ? await officeText(data, ext) : data.toString('utf8').trim();
    } catch (error) {
        console.error('Could not read a lesson document:', error);
    }
    if (!text) throw new UnreadableDocumentError(`No text could be read from "${title}". Save it as a PDF and upload it again.`);
    return { title, kind: 'text', text };
}

/** Fetches one uploaded lesson document. Throws UnreadableDocumentError with a message for the teacher. */
export async function loadLessonDocument(resource: { title: string; fileUrl: string }, schoolId: string): Promise<AiDocument> {
    const path = lessonDocumentPath(resource.fileUrl);
    if (!path || !path.startsWith(`schools/${schoolId}/`)) {
        throw new UnreadableDocumentError(`"${resource.title}" can't be read. Choose an uploaded PDF, Word, PowerPoint or text file.`);
    }
    const file = await get(path, { access: 'private' });
    if (!file || file.statusCode !== 200 || file.blob.size > MAX_UPLOAD_BYTES) {
        throw new UnreadableDocumentError(`"${resource.title}" could not be opened. Upload it again.`);
    }
    const data = Buffer.from(await new Response(file.stream).arrayBuffer());
    return toAiDocument(resource.title, fileExtension(path), data);
}
