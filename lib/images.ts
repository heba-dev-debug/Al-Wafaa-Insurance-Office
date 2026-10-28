// Shrinking photos in the browser before upload (D-30): WebP, at most 2000px wide.

export const MAX_IMAGE_WIDTH = 2000;
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
const WEBP_QUALITY = 0.82;

export type PreparedFile = { ok: true; file: File } | { ok: false; name: string; message: string };

function webpName(name: string) {
  return `${name.replace(/\.[^.]+$/, "") || "صورة"}.webp`;
}

async function shrinkImage(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_IMAGE_WIDTH / bitmap.width);
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", WEBP_QUALITY));
  // Some browsers can't write WebP and hand back PNG; that is still smaller than the photo.
  if (!blob) throw new Error("no blob");
  const type = blob.type || "image/webp";
  const name = type === "image/webp" ? webpName(file.name) : file.name;
  return new File([blob], name, { type, lastModified: file.lastModified });
}

/** Checks one picked file and shrinks it if it is a photo. PDFs go up as they are. */
export async function prepareFile(file: File): Promise<PreparedFile> {
  if (file.type === "application/pdf") {
    if (file.size > MAX_PDF_BYTES) return { ok: false, name: file.name, message: "ملف الـ PDF أكبر من 10 ميجا." };
    return { ok: true, file };
  }
  if (file.type.startsWith("image/")) {
    try {
      return { ok: true, file: await shrinkImage(file) };
    } catch {
      return {
        ok: false,
        name: file.name,
        message: "ما قدرنا نفتح الصورة. الصيغ المقبولة: JPG أو PNG أو WebP. صور iPhone (HEIC): الإعدادات ← الكاميرا ← «الأكثر توافقًا».",
      };
    }
  }
  return { ok: false, name: file.name, message: "بنقبل صور أو PDF بس." };
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
