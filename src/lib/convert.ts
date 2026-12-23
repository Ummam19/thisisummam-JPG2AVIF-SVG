import {
  decodeWithBuiltinDecoder,
  decompressSvgz,
  extractBestIcoEntry,
} from "./image-decoders";
import {
  ACCEPT_ATTRIBUTE,
  findFormatSpec,
  getFileExtension,
  getFormatLabel,
  isSupportedImage,
} from "./image-formats";

export { ACCEPT_ATTRIBUTE, getFormatLabel, isSupportedImage };

export type OutputFormat = "avif" | "svg";

export type ResizeOptions = {
  width: number;
  height: number;
};

export type ConvertedImage = {
  blob: Blob;
  url: string;
  width: number;
  height: number;
  bytes: number;
};

export type DecodedPreview = {
  url: string;
  width: number;
  height: number;
  formatLabel: string;
  /** True when the URL is a freshly created object URL owned by the caller. */
  bitmap?: ImageBitmap;
};

const AVIF_EDGES = [2400, 1600, 960] as const;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb >= 10 ? kb.toFixed(0) : kb.toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function outputName(filename: string, format: OutputFormat): string {
  const base = filename.replace(/\.[^.]+$/, "").trim() || "image";
  return `${base}.${format}`;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function clampDimension(value: number): number {
  return Math.min(8192, Math.max(1, Math.round(value)));
}

function fitSize(width: number, height: number, maxEdge: number) {
  const edge = Math.max(width, height);
  if (edge <= maxEdge) return { width, height };
  const scale = maxEdge / edge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function imageDataToCanvas(imageData: ImageData): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = imageData.width;
  canvas.height = imageData.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas tidak tersedia di browser ini.");
  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement, type = "image/png"): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Gagal membuat pratinjau gambar."));
    }, type);
  });
}

function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Browser tidak dapat memuat gambar ini."));
    };
    img.src = url;
  });
}

async function bitmapFromBlob(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    try {
      return await createImageBitmap(blob);
    } catch {
      const img = await loadImageElement(blob);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (w < 1 || h < 1) throw new Error("Dimensi gambar tidak terbaca.");
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas tidak tersedia di browser ini.");
      ctx.drawImage(img, 0, 0, w, h);
      return createImageBitmap(canvas);
    }
  }
}

export async function decodeImageFile(file: File): Promise<{ bitmap: ImageBitmap; formatLabel: string }> {
  const ext = getFileExtension(file.name);
  const spec = findFormatSpec(file);
  const formatLabel = getFormatLabel(file);

  // 1. SVGZ (gzipped SVG)
  if (ext === "svgz") {
    const svgBlob = await decompressSvgz(file);
    const bitmap = await bitmapFromBlob(svgBlob);
    return { bitmap, formatLabel };
  }

  // 2. Native browser decoding (JPEG, PNG, WebP, AVIF, GIF, BMP, SVG, and Safari HEIC/TIFF/JP2/JXL)
  try {
    const bitmap = await bitmapFromBlob(file);
    return { bitmap, formatLabel };
  } catch {
    // Fall through to built-in pure-TS decoders
  }

  // 3. ICO / CUR container fallback
  if (ext === "ico" || ext === "cur") {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const entry = extractBestIcoEntry(bytes);
      if (entry.pngBlob) {
        const bitmap = await bitmapFromBlob(entry.pngBlob);
        return { bitmap, formatLabel };
      }
      if (entry.imageData) {
        const bitmap = await createImageBitmap(imageDataToCanvas(entry.imageData));
        return { bitmap, formatLabel };
      }
    } catch {
      // Fall through to helpful error
    }
  }

  // 4. Built-in zero-dependency decoders (QOI, FF, PNM/PAM/PFM, TGA, PCX, XBM, XPM, HDR, RAS, SGI, IFF/ILBM, PSD/PSB, FITS, DPX, CIN)
  let decoderError: string | undefined;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const imageData = decodeWithBuiltinDecoder(ext, bytes);
    if (imageData) {
      const bitmap = await createImageBitmap(imageDataToCanvas(imageData));
      return { bitmap, formatLabel };
    }
  } catch (err) {
    decoderError = err instanceof Error ? err.message : undefined;
  }

  if (decoderError) {
    throw new Error(`Gagal membaca ${formatLabel}: ${decoderError}`);
  }
  if (spec?.note) {
    throw new Error(`Format ${formatLabel} diterima, tetapi belum dapat didekode langsung di browser ini. ${spec.note}`);
  }
  throw new Error(
    `Format ${formatLabel} belum didukung secara native oleh browser ini. Coba browser lain (mis. Safari untuk HEIC/TIFF/JXL) atau konversi ke PNG/JPEG terlebih dahulu.`,
  );
}

export async function preparePreview(file: File): Promise<DecodedPreview> {
  const formatLabel = getFormatLabel(file);
  const { bitmap } = await decodeImageFile(file);
  const width = bitmap.width;
  const height = bitmap.height;

  // Use native object URL directly for fast standard browser formats
  const ext = getFileExtension(file.name);
  const nativePreviewExts = new Set(["jpg", "jpeg", "jpe", "jfif", "png", "webp", "avif", "gif", "bmp", "dib", "svg", "ico"]);
  if (nativePreviewExts.has(ext)) {
    const url = URL.createObjectURL(file);
    bitmap.close?.();
    return { url, width, height, formatLabel };
  }

  // For custom-decoded formats, render a PNG preview blob so <img> always displays it
  const { canvas } = drawBitmap(bitmap, 1600);
  const previewBlob = await canvasToBlob(canvas, "image/png");
  const url = URL.createObjectURL(previewBlob);
  bitmap.close?.();
  return { url, width, height, formatLabel };
}

function drawBitmap(bitmap: ImageBitmap, maxEdge: number, resize?: ResizeOptions) {
  const { width, height } = resize
    ? { width: clampDimension(resize.width), height: clampDimension(resize.height) }
    : fitSize(bitmap.width, bitmap.height, maxEdge);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas tidak tersedia di browser ini.");

  if (resize) {
    const srcRatio = bitmap.width / bitmap.height;
    const dstRatio = width / height;

    if (Math.abs(srcRatio - dstRatio) > 0.005) {
      let sx = 0;
      let sy = 0;
      let sw = bitmap.width;
      let sh = bitmap.height;

      if (srcRatio > dstRatio) {
        sw = bitmap.height * dstRatio;
        sx = (bitmap.width - sw) / 2;
      } else {
        sh = bitmap.width / dstRatio;
        sy = (bitmap.height - sh) / 2;
      }

      ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);
    } else {
      ctx.drawImage(bitmap, 0, 0, width, height);
    }
  } else {
    ctx.drawImage(bitmap, 0, 0, width, height);
  }

  return { canvas, ctx, width, height };
}

function hasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  const data = ctx.getImageData(0, 0, width, height).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i]! < 255) return true;
  }
  return false;
}

function asBytes(data: ArrayBuffer | Uint8Array): Uint8Array {
  if (data instanceof Uint8Array) {
    return data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
      ? data
      : data.slice();
  }
  return new Uint8Array(data);
}

async function encodeAvif(
  bitmap: ImageBitmap,
  edge: number,
  resize?: ResizeOptions,
): Promise<ConvertedImage> {
  const encode = (await import("@jsquash/avif/encode")).default;
  const { ctx, width, height } = drawBitmap(bitmap, edge, resize);
  const imageData = ctx.getImageData(0, 0, width, height);
  const raw = await encode(imageData, {
    quality: 60,
    speed: 7,
    subsample: 1,
  });
  const bytes = asBytes(raw);
  if (bytes.byteLength < 16) throw new Error("Encoding error.");
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  const blob = new Blob([copy], { type: "image/avif" });
  return {
    blob,
    url: URL.createObjectURL(blob),
    width,
    height,
    bytes: blob.size,
  };
}

async function toAvif(bitmap: ImageBitmap, resize?: ResizeOptions): Promise<ConvertedImage> {
  if (resize) {
    return encodeAvif(bitmap, Math.max(resize.width, resize.height), resize);
  }

  let lastError: unknown;
  for (const edge of AVIF_EDGES) {
    try {
      return await encodeAvif(bitmap, edge);
    } catch (error) {
      lastError = error;
    }
  }

  if (lastError instanceof Error) throw lastError;
  throw new Error("Gagal mengonversi ke AVIF.");
}

async function toSvg(bitmap: ImageBitmap, resize?: ResizeOptions): Promise<ConvertedImage> {
  const { canvas, ctx, width, height } = drawBitmap(bitmap, 2400, resize);
  const transparent = hasTransparency(ctx, width, height);
  const href = transparent
    ? canvas.toDataURL("image/png")
    : canvas.toDataURL("image/jpeg", 0.92);
  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<image width="${width}" height="${height}" href="${href}" preserveAspectRatio="xMidYMid meet"/>` +
    `</svg>\n`;
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  return {
    blob,
    url: URL.createObjectURL(blob),
    width,
    height,
    bytes: blob.size,
  };
}

export async function convertImage(
  file: File,
  format: OutputFormat,
  resize?: ResizeOptions,
): Promise<ConvertedImage> {
  const { bitmap } = await decodeImageFile(file);
  try {
    return format === "avif" ? await toAvif(bitmap, resize) : await toSvg(bitmap, resize);
  } finally {
    bitmap.close?.();
  }
}