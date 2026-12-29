/**
 * Resize and compress an uploaded image file to <= maxBytes (default 1 MB)
 * whenever its original size exceeds thresholdBytes (default 2 MB).
 * Falls back gracefully to the original file if canvas decoding fails.
 */
export async function resizeImageIfNeeded(
  file,
  {
    thresholdBytes = 2 * 1024 * 1024,
    maxBytes = 1 * 1024 * 1024,
  } = {}
) {
  if (!file || !file.type?.startsWith('image/') || file.size <= thresholdBytes) {
    return { file, resized: false };
  }

  let bitmap = null;
  let objectUrl = null;
  let width = 0;
  let height = 0;

  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
    } else {
      objectUrl = URL.createObjectURL(file);
      bitmap = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = objectUrl;
      });
      width = bitmap.naturalWidth || bitmap.width;
      height = bitmap.naturalHeight || bitmap.height;
    }

    if (!width || !height) {
      return { file, resized: false };
    }

    const origMax = Math.max(width, height);
    const dimCandidates = [1920, 1600, 1280, 1024, 800]
      .filter((d) => d <= origMax);
    if (dimCandidates.length === 0) {
      dimCandidates.push(origMax);
    }

    const qualities = [0.82, 0.72, 0.62, 0.52, 0.42];
    let bestBlob = null;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { file, resized: false };
    }

    const encodeBlob = (quality) =>
      new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
      });

    for (const dim of dimCandidates) {
      const scale = Math.min(1, dim / origMax);
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      for (const q of qualities) {
        const blob = await encodeBlob(q);
        if (!blob) continue;
        if (!bestBlob || blob.size < bestBlob.size) {
          bestBlob = blob;
        }
        if (blob.size <= maxBytes) {
          const baseName = (file.name || 'evidence').replace(/\.[^/.]+$/, '');
          return {
            file: new File([blob], `${baseName}.jpg`, {
              type: 'image/jpeg',
              lastModified: Date.now(),
            }),
            resized: true,
          };
        }
      }
    }

    if (bestBlob && bestBlob.size < file.size) {
      const baseName = (file.name || 'evidence').replace(/\.[^/.]+$/, '');
      return {
        file: new File([bestBlob], `${baseName}.jpg`, {
          type: 'image/jpeg',
          lastModified: Date.now(),
        }),
        resized: true,
      };
    }

    return { file, resized: false };
  } catch {
    return { file, resized: false };
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
