export type FormatCategory = "native" | "builtin-decoder" | "browser-dependent";

export type ImageFormatSpec = {
  id: string;
  label: string;
  extensions: readonly string[];
  mimes: readonly string[];
  category: FormatCategory;
  note?: string;
};

export const IMAGE_FORMATS: readonly ImageFormatSpec[] = [
  // Raster standar & modern (native browser)
  {
    id: "jpeg",
    label: "JPEG/JPG",
    extensions: ["jpg", "jpeg", "jpe", "jfif"],
    mimes: ["image/jpeg", "image/jpg", "image/pjpeg"],
    category: "native",
  },
  {
    id: "png",
    label: "PNG",
    extensions: ["png"],
    mimes: ["image/png"],
    category: "native",
  },
  {
    id: "webp",
    label: "WebP",
    extensions: ["webp"],
    mimes: ["image/webp"],
    category: "native",
  },
  {
    id: "avif",
    label: "AVIF",
    extensions: ["avif"],
    mimes: ["image/avif"],
    category: "native",
  },
  {
    id: "gif",
    label: "GIF",
    extensions: ["gif"],
    mimes: ["image/gif"],
    category: "native",
  },
  {
    id: "bmp",
    label: "BMP",
    extensions: ["bmp", "dib"],
    mimes: ["image/bmp", "image/x-ms-bmp", "image/x-bmp"],
    category: "native",
  },
  {
    id: "ico",
    label: "ICO",
    extensions: ["ico"],
    mimes: ["image/x-icon", "image/vnd.microsoft.icon"],
    category: "builtin-decoder",
  },
  {
    id: "cur",
    label: "CUR",
    extensions: ["cur"],
    mimes: ["image/x-win-bitmap", "image/x-icon"],
    category: "builtin-decoder",
  },
  {
    id: "svg",
    label: "SVG",
    extensions: ["svg", "svgz"],
    mimes: ["image/svg+xml"],
    category: "native",
  },

  // Raster klasik / teknis (decoder bawaan TypeScript di browser)
  {
    id: "qoi",
    label: "QOI",
    extensions: ["qoi"],
    mimes: ["image/qoi", "image/x-qoi"],
    category: "builtin-decoder",
  },
  {
    id: "ff",
    label: "Farbfeld (FF)",
    extensions: ["ff"],
    mimes: ["image/farbfeld", "image/x-farbfeld"],
    category: "builtin-decoder",
  },
  {
    id: "ppm",
    label: "PPM",
    extensions: ["ppm"],
    mimes: ["image/x-portable-pixmap"],
    category: "builtin-decoder",
  },
  {
    id: "pgm",
    label: "PGM",
    extensions: ["pgm"],
    mimes: ["image/x-portable-graymap"],
    category: "builtin-decoder",
  },
  {
    id: "pbm",
    label: "PBM",
    extensions: ["pbm"],
    mimes: ["image/x-portable-bitmap"],
    category: "builtin-decoder",
  },
  {
    id: "pnm",
    label: "PNM",
    extensions: ["pnm"],
    mimes: ["image/x-portable-anymap"],
    category: "builtin-decoder",
  },
  {
    id: "pam",
    label: "PAM",
    extensions: ["pam"],
    mimes: ["image/x-portable-arbitrarymap"],
    category: "builtin-decoder",
  },
  {
    id: "pfm",
    label: "PFM",
    extensions: ["pfm"],
    mimes: ["image/x-portable-floatmap"],
    category: "builtin-decoder",
  },
  {
    id: "tga",
    label: "TGA",
    extensions: ["tga", "icb", "vda", "vst"],
    mimes: ["image/x-tga", "image/x-targa", "image/tga"],
    category: "builtin-decoder",
  },
  {
    id: "pcx",
    label: "PCX",
    extensions: ["pcx"],
    mimes: ["image/x-pcx", "image/vnd.zbrush.pcx"],
    category: "builtin-decoder",
  },
  {
    id: "xbm",
    label: "XBM",
    extensions: ["xbm"],
    mimes: ["image/x-xbitmap"],
    category: "builtin-decoder",
  },
  {
    id: "xpm",
    label: "XPM",
    extensions: ["xpm"],
    mimes: ["image/x-xpixmap"],
    category: "builtin-decoder",
  },
  {
    id: "iff",
    label: "IFF/ILBM",
    extensions: ["iff", "ilbm", "lbm"],
    mimes: ["image/x-ilbm", "image/x-iff"],
    category: "builtin-decoder",
  },
  {
    id: "ras",
    label: "Sun Raster (RAS)",
    extensions: ["ras", "sun"],
    mimes: ["image/x-cmu-raster", "image/x-sun-raster"],
    category: "builtin-decoder",
  },
  {
    id: "sgi",
    label: "SGI (RGB/RGBA)",
    extensions: ["sgi", "rgb", "rgba", "bw", "int", "inta"],
    mimes: ["image/x-rgb", "image/sgi"],
    category: "builtin-decoder",
  },
  {
    id: "hdr",
    label: "HDR (Radiance RGBE)",
    extensions: ["hdr", "rgbe"],
    mimes: ["image/vnd.radiance", "image/x-hdr"],
    category: "builtin-decoder",
  },
  {
    id: "psd",
    label: "PSD",
    extensions: ["psd"],
    mimes: ["image/vnd.adobe.photoshop", "image/x-photoshop", "image/psd"],
    category: "builtin-decoder",
    note: "Membaca data komposit 8-bit RGB/Grayscale/CMYK (tanpa lapisan teks/efek kompleks).",
  },
  {
    id: "psb",
    label: "PSB",
    extensions: ["psb"],
    mimes: ["image/vnd.adobe.photoshop", "image/x-psb"],
    category: "builtin-decoder",
    note: "Membaca data komposit 8-bit RGB/Grayscale/CMYK jika ukuran masih muat di memori browser.",
  },
  {
    id: "fits",
    label: "FITS",
    extensions: ["fits", "fit", "fts"],
    mimes: ["image/fits", "application/fits"],
    category: "builtin-decoder",
  },
  {
    id: "dpx",
    label: "DPX",
    extensions: ["dpx"],
    mimes: ["image/x-dpx", "image/dpx"],
    category: "builtin-decoder",
  },
  {
    id: "cin",
    label: "CIN (Cineon)",
    extensions: ["cin"],
    mimes: ["image/x-cineon", "image/cineon"],
    category: "builtin-decoder",
  },

  // Format bergantung pada dukungan native browser / decoder khusus (WASM atau server)
  {
    id: "heif",
    label: "HEIF/HEIC",
    extensions: ["heif", "heic", "hif"],
    mimes: ["image/heif", "image/heic", "image/heif-sequence", "image/heic-sequence"],
    category: "browser-dependent",
    note: "Didukung native di Safari/iOS. Di Chrome/Firefox/Edge memerlukan decoder WASM tambahan atau konversi terlebih dahulu.",
  },
  {
    id: "tiff",
    label: "TIFF/TIF",
    extensions: ["tiff", "tif"],
    mimes: ["image/tiff", "image/tiff-fx"],
    category: "browser-dependent",
    note: "Didukung native di Safari. Di browser lain memerlukan decoder WASM tambahan.",
  },
  {
    id: "jp2",
    label: "JPEG 2000 (JP2/J2K)",
    extensions: ["jp2", "j2k", "jpf", "jpx", "jpm", "mj2"],
    mimes: ["image/jp2", "image/jpx", "image/jpm"],
    category: "browser-dependent",
    note: "Didukung native di Safari. Di browser lain memerlukan decoder WASM OpenJPEG.",
  },
  {
    id: "jxl",
    label: "JPEG XL (JXL)",
    extensions: ["jxl"],
    mimes: ["image/jxl"],
    category: "browser-dependent",
    note: "Didukung native di Safari 17+ / browser dengan dukungan JXL aktif.",
  },
  {
    id: "jxr",
    label: "JPEG XR (JXR)",
    extensions: ["jxr", "hdp", "wdp"],
    mimes: ["image/vnd.ms-photo", "image/jxr"],
    category: "browser-dependent",
    note: "Umumnya memerlukan dukungan sistem/browser tertentu atau decoder server.",
  },
  {
    id: "jls",
    label: "JPEG-LS",
    extensions: ["jls"],
    mimes: ["image/jls"],
    category: "browser-dependent",
    note: "Format lossless medis/teknis yang memerlukan decoder WASM/server khusus.",
  },
  {
    id: "jxt",
    label: "JPEG XT",
    extensions: ["jxt"],
    mimes: ["image/jpeg"],
    category: "browser-dependent",
    note: "Jika file kompatibel dengan JPEG dasar, browser dapat membacanya otomatis.",
  },
  {
    id: "exr",
    label: "EXR (OpenEXR)",
    extensions: ["exr"],
    mimes: ["image/x-exr", "image/aces"],
    category: "browser-dependent",
    note: "Format HDR film yang memerlukan decoder WASM OpenEXR untuk browser non-native.",
  },
  {
    id: "pic",
    label: "PIC",
    extensions: ["pic", "pict", "pct"],
    mimes: ["image/x-pict", "image/pict", "image/x-pic"],
    category: "browser-dependent",
    note: "Memerlukan decoder khusus di luar dukungan native browser modern.",
  },
  {
    id: "cgm",
    label: "CGM",
    extensions: ["cgm"],
    mimes: ["image/cgm"],
    category: "browser-dependent",
    note: "Format vektor CAD lama; perlu dikonversi ke SVG/PNG terlebih dahulu di luar browser.",
  },
  {
    id: "wmf",
    label: "WMF",
    extensions: ["wmf"],
    mimes: ["image/wmf", "image/x-wmf", "application/x-msmetafile"],
    category: "browser-dependent",
    note: "Format metafile Windows; memerlukan konverter server/WASM untuk dirender di browser.",
  },
  {
    id: "emf",
    label: "EMF",
    extensions: ["emf", "emz"],
    mimes: ["image/emf", "image/x-emf", "application/x-msmetafile"],
    category: "browser-dependent",
    note: "Format Enhanced Metafile Windows; memerlukan konverter server/WASM untuk dirender di browser.",
  },
  {
    id: "gerber",
    label: "Gerber (RS-274X)",
    extensions: ["gbr", "ger", "gtl", "gbl", "gts", "gbs", "gto", "gbo", "gtp", "gbp", "gm1"],
    mimes: ["application/vnd.gerber", "text/plain"],
    category: "browser-dependent",
    note: "Format PCB vector; memerlukan renderer Gerber khusus (mis. gerber-to-svg).",
  },
  {
    id: "pdf",
    label: "PDF",
    extensions: ["pdf"],
    mimes: ["application/pdf"],
    category: "browser-dependent",
    note: "Memerlukan PDF.js / decoder server untuk merender halaman PDF ke canvas di semua browser.",
  },
  {
    id: "eps",
    label: "EPS",
    extensions: ["eps", "epsf", "epsi"],
    mimes: ["application/postscript", "image/x-eps"],
    category: "browser-dependent",
    note: "Format PostScript yang memerlukan Ghostscript / konverter server.",
  },
  {
    id: "ps",
    label: "PostScript (PS)",
    extensions: ["ps"],
    mimes: ["application/postscript"],
    category: "browser-dependent",
    note: "Memerlukan Ghostscript / konverter server untuk merender ke bitmap.",
  },
  {
    id: "djvu",
    label: "DjVu (DJV/DJVU)",
    extensions: ["djv", "djvu"],
    mimes: ["image/vnd.djvu", "image/x-djvu"],
    category: "browser-dependent",
    note: "Memerlukan decoder DjVu.js / server untuk merender halaman ke gambar.",
  },
] as const;

const EXTENSION_MAP = new Map<string, ImageFormatSpec>();
const MIME_MAP = new Map<string, ImageFormatSpec>();

for (const fmt of IMAGE_FORMATS) {
  for (const ext of fmt.extensions) {
    EXTENSION_MAP.set(ext.toLowerCase(), fmt);
  }
  for (const mime of fmt.mimes) {
    if (mime !== "text/plain") {
      MIME_MAP.set(mime.toLowerCase(), fmt);
    }
  }
}

export const ACCEPT_ATTRIBUTE: string = Array.from(
  new Set([
    ...IMAGE_FORMATS.flatMap((f) => f.mimes.filter((m) => m !== "text/plain")),
    ...IMAGE_FORMATS.flatMap((f) => f.extensions.map((ext) => `.${ext}`)),
  ]),
).join(",");

export function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx >= 0 ? filename.slice(idx + 1).toLowerCase() : "";
}

export function findFormatSpec(file: File): ImageFormatSpec | undefined {
  const ext = getFileExtension(file.name);
  if (ext && EXTENSION_MAP.has(ext)) {
    return EXTENSION_MAP.get(ext);
  }
  if (file.type) {
    const lowerMime = file.type.toLowerCase().split(";", 1)[0] ?? "";
    if (MIME_MAP.has(lowerMime)) {
      return MIME_MAP.get(lowerMime);
    }
  }
  return undefined;
}

export function isSupportedImage(file: File): boolean {
  if (findFormatSpec(file)) return true;
  if (file.type.startsWith("image/")) return true;
  return false;
}

export function getFormatLabel(file: File): string {
  const spec = findFormatSpec(file);
  if (spec) return spec.label;
  const ext = getFileExtension(file.name);
  if (ext) return ext.toUpperCase();
  return "IMAGE";
}
