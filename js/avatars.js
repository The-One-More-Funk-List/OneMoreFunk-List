export const iconKey = name => String(name || '').trim().toLowerCase();

export function parseIcons(data) {
    if (!data || Array.isArray(data) || typeof data !== 'object') throw Error('Invalid player icons.');
    const icons = new Map();
    for (const [name, src] of Object.entries(data)) {
        if (typeof src !== 'string' || !/^data:image\/(webp|png);base64,[a-zA-Z0-9+/]+=*$/.test(src)) throw Error('Invalid player icon.');
        icons.set(iconKey(name), src);
    }
    return icons;
}

let cache;
export function loadIcons() {
    return cache ??= fetch('/data/_avatars.json').then(res => res.json()).then(parseIcons)
        .catch(() => { cache = undefined; return new Map(); });
}

export async function makeIcon(file) {
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)
        throw Error('Choose a PNG, JPEG or WebP up to 10 MB.');
    let bitmap;
    try {
        bitmap = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 96;
        const side = Math.min(bitmap.width, bitmap.height);
        canvas.getContext('2d').drawImage(bitmap, (bitmap.width-side)/2, (bitmap.height-side)/2, side, side, 0, 0, 96, 96);
        return canvas.toDataURL('image/webp', .86);
    } catch {
        throw Error('Could not open that image. Try another PNG, JPEG or WebP.');
    } finally {
        bitmap?.close();
    }
}
