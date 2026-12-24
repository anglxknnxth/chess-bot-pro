// One screenshot when you ask for it (the browser asks which screen, window or tab), and images
// pasted from the clipboard. Nothing keeps watching the screen: sharing stops after the first frame.

/** Takes one picture of the screen, window or tab you pick. Returns a PNG data URL. */
export async function captureScreen(): Promise<string> {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('This browser cannot take screenshots. Use Win+Shift+S, then Ctrl+V here.');
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  try {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    for (let i = 0; i < 40 && !video.videoWidth; i++) await new Promise((r) => setTimeout(r, 50));
    // One more frame so the picker overlay is gone from the picture.
    await new Promise((r) => setTimeout(r, 150));
    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    c.getContext('2d')!.drawImage(video, 0, 0);
    return c.toDataURL('image/png');
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

/** A friendly line for a failed or cancelled screenshot. */
export function captureError(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'AbortError') return 'Screenshot cancelled.';
  return (e as Error)?.message || 'Could not take a screenshot.';
}

export function fileToDataUrl(f: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(f);
  });
}

/** The image in a paste event, if there is one (text pastes are left alone). */
export function clipboardImage(e: ClipboardEvent): File | null {
  for (const it of Array.from(e.clipboardData?.items ?? [])) if (it.kind === 'file' && it.type.startsWith('image/')) return it.getAsFile();
  return null;
}

/** Part of an image, as fractions 0..1 of its width and height. */
export interface Region { x: number; y: number; w: number; h: number }

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Could not open the image.'));
    img.src = src;
  });
}

/** Crops (optional) and scales down to at most `max` px on the long side, as JPEG for the board reader. */
export async function prepareImage(src: string, region?: Region, max = 1600): Promise<string> {
  const img = await loadImage(src);
  const sx = region ? region.x * img.naturalWidth : 0;
  const sy = region ? region.y * img.naturalHeight : 0;
  const sw = region ? region.w * img.naturalWidth : img.naturalWidth;
  const sh = region ? region.h * img.naturalHeight : img.naturalHeight;
  const scale = Math.min(1, max / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.92);
}
