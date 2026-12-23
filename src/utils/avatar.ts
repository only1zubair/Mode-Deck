const AVATAR_KEY_PREFIX = 'modeldeck_avatar_v1_';
const ACCEPTED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB input cap
const OUTPUT_SIZE = 256;

export function getAvatarStorageKey(uid: string): string {
  return `${AVATAR_KEY_PREFIX}${uid}`;
}

export function loadLocalAvatar(uid: string): string | null {
  try {
    const val = localStorage.getItem(getAvatarStorageKey(uid));
    if (val && /^data:image\/(webp|jpeg|png);base64,/.test(val)) {
      return val;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLocalAvatar(uid: string, dataUrl: string): void {
  if (!/^data:image\/(webp|jpeg|png);base64,/.test(dataUrl)) {
    throw new Error('Unsupported avatar image format.');
  }
  try {
    localStorage.setItem(getAvatarStorageKey(uid), dataUrl);
  } catch {
    throw new Error('Browser storage is full. Please choose a smaller image.');
  }
}

export function deleteLocalAvatar(uid: string): void {
  try {
    localStorage.removeItem(getAvatarStorageKey(uid));
  } catch {
    // ignore storage errors
  }
}

export function resolveAvatarUrl(
  localAvatar: string | null,
  profilePhotoUrl?: string | null,
  googlePhotoUrl?: string | null
): string | null {
  if (localAvatar && /^data:image\/(webp|jpeg|png);base64,/.test(localAvatar)) {
    return localAvatar;
  }
  const trimmedProfile = (profilePhotoUrl ?? '').trim();
  if (trimmedProfile && /^https:\/\/[^\s]+$/.test(trimmedProfile)) {
    return trimmedProfile;
  }
  const trimmedGoogle = (googlePhotoUrl ?? '').trim();
  if (trimmedGoogle && /^https:\/\/[^\s]+$/.test(trimmedGoogle)) {
    return trimmedGoogle;
  }
  return null;
}

export async function processAvatarFile(file: File): Promise<string> {
  if (!ACCEPTED_TYPES.has(file.type)) {
    throw new Error('Please choose a PNG, JPG, WebP, or GIF image.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Image must be 10 MB or smaller.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image file.'));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error('Image dimensions could not be determined.');
    }

    // Center-crop to square so avatars always frame cleanly
    const side = Math.min(srcW, srcH);
    const sx = (srcW - side) / 2;
    const sy = (srcH - side) / 2;

    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to process image in this browser.');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, side, side, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

    let dataUrl = canvas.toDataURL('image/webp', 0.84);
    if (!dataUrl.startsWith('data:image/webp;base64,')) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
