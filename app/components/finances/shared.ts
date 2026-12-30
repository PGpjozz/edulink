import { formatMoney } from '@/lib/format';

export const cents = (c: number) => formatMoney(c / 100);

export class RepeatError extends Error {}

/** Sends JSON and returns the answer, or throws with the server's message. */
export async function send(url: string, method: string, body: unknown) {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 409 && data.repeat) throw new RepeatError(data.error);
    if (!res.ok) throw new Error(data.error || 'Could not save');
    return data;
}

/** Phone photos are often bigger than the 4 MB limit: make them smaller before sending, still easy to read. */
export async function shrinkPhoto(file: File): Promise<File> {
    if (!file.type.startsWith('image/') || file.size < 1_500_000) return file;
    try {
        const image = await createImageBitmap(file);
        const scale = Math.min(1, 2200 / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82));
        return blob && blob.size < file.size ? new File([blob], `${file.name.replace(/\.[^.]*$/, '')}.jpg`, { type: 'image/jpeg' }) : file;
    } catch {
        return file; // A type this browser can't read: the upload checks the size.
    }
}
