/**
 * Client-side image resizer & compressor for KPI evidence uploads.
 * Resizes images to a max dimension (default 900px) and encodes as WebP (or JPEG fallback)
 * before uploading, dramatically reducing bandwidth and backend CPU/memory usage.
 */

export function formatFileSize(bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function loadImageElement(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Unsupported or corrupted image file. Please use JPG, PNG, or WEBP.'));
        };
        img.src = url;
    });
}

function canvasToBlob(canvas, mimeType, quality) {
    return new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    });
}

export async function compressImageFile(file, { maxDimension = 900, quality = 0.82 } = {}) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext === 'heic' || ext === 'heif') {
        throw new Error('HEIC/HEIF photos are not supported. Please convert to JPG or PNG first.');
    }

    const originalSize = file.size;

    // Never resize or re-compress photos that are already <= 100 KB so sharp details/text stay readable
    if (
        originalSize <= 100 * 1024 &&
        ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
    ) {
        return {
            file,
            previewUrl: URL.createObjectURL(file),
            originalSize,
            compressedSize: file.size,
            width: null,
            height: null,
            skipped: true,
        };
    }

    let source;
    let width;
    let height;
    let usedBitmap = false;

    if (typeof createImageBitmap === 'function') {
        try {
            source = await createImageBitmap(file, { imageOrientation: 'from-image' });
            width = source.width;
            height = source.height;
            usedBitmap = true;
        } catch {
            source = await loadImageElement(file);
            width = source.naturalWidth || source.width;
            height = source.naturalHeight || source.height;
        }
    } else {
        source = await loadImageElement(file);
        width = source.naturalWidth || source.width;
        height = source.naturalHeight || source.height;
    }

    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    // If already small enough and in a supported format, skip re-encoding
    const isAlreadyOptimal =
        scale === 1 &&
        originalSize <= 150 * 1024 &&
        ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);

    if (isAlreadyOptimal) {
        if (usedBitmap && typeof source.close === 'function') {
            source.close();
        }
        return {
            file,
            previewUrl: URL.createObjectURL(file),
            originalSize,
            compressedSize: file.size,
            width,
            height,
        };
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

    if (usedBitmap && typeof source.close === 'function') {
        source.close();
    }

    // Prefer WebP for best size/quality ratio, fall back to JPEG
    let outputMime = 'image/webp';
    let blob = await canvasToBlob(canvas, 'image/webp', quality);

    if (!blob || blob.type !== 'image/webp') {
        outputMime = 'image/jpeg';
        blob = await canvasToBlob(canvas, 'image/jpeg', 0.85);
    }

    if (!blob) {
        throw new Error('Failed to compress image.');
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'evidence';
    const outExt = outputMime === 'image/webp' ? 'webp' : 'jpg';
    const resizedFile = new File([blob], `${baseName}.${outExt}`, {
        type: outputMime,
        lastModified: Date.now(),
    });

    return {
        file: resizedFile,
        previewUrl: URL.createObjectURL(resizedFile),
        originalSize,
        compressedSize: resizedFile.size,
        width: targetWidth,
        height: targetHeight,
    };
}
