/**
 * Zero-dependency pure TypeScript fallback decoders for classic, technical,
 * and HDR raster formats that browsers do not decode natively via <img>.
 *
 * All decoders return standard RGBA ImageData (Uint8ClampedArray) capped safely
 * so malicious/corrupt headers cannot exhaust browser memory.
 */

const MAX_DECODE_DIM = 16384;
const MAX_DECODE_PIXELS = 40_000_000;

function ensureDimensions(width: number, height: number, format: string) {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 1 ||
    height < 1 ||
    width > MAX_DECODE_DIM ||
    height > MAX_DECODE_DIM ||
    width * height > MAX_DECODE_PIXELS
  ) {
    throw new Error(`Dimensi gambar ${format} tidak valid atau terlalu besar (${width}×${height}).`);
  }
}

function makeImageData(width: number, height: number, data: Uint8ClampedArray): ImageData {
  const copy = new Uint8ClampedArray(width * height * 4);
  copy.set(data.subarray(0, copy.length));
  return new ImageData(copy, width, height);
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

function linearToSrgbByte(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0;
  const s = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return clampByte(s * 255);
}

function toneMapReinhard(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 0) return 0;
  return linearToSrgbByte(linear / (1 + linear));
}

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  let out = "";
  for (let i = start; i < Math.min(bytes.length, start + len); i++) {
    out += String.fromCharCode(bytes[i]!);
  }
  return out;
}

// ---------------------------------------------------------------------------
// QOI (Quite OK Image Format)
// ---------------------------------------------------------------------------
function decodeQoi(bytes: Uint8Array): ImageData {
  if (bytes.length < 14 || readAscii(bytes, 0, 4) !== "qoif") {
    throw new Error("Header QOI tidak valid.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(4, false);
  const height = view.getUint32(8, false);
  ensureDimensions(width, height, "QOI");

  const out = new Uint8ClampedArray(width * height * 4);
  const index = new Uint8Array(64 * 4);
  let r = 0,
    g = 0,
    b = 0,
    a = 255;
  let run = 0;
  let p = 14;
  const end = bytes.length - 8;

  for (let px = 0; px < width * height; px++) {
    if (run > 0) {
      run--;
    } else if (p < end) {
      const b1 = bytes[p++]!;
      if (b1 === 0xfe) {
        r = bytes[p++]!;
        g = bytes[p++]!;
        b = bytes[p++]!;
      } else if (b1 === 0xff) {
        r = bytes[p++]!;
        g = bytes[p++]!;
        b = bytes[p++]!;
        a = bytes[p++]!;
      } else if ((b1 & 0xc0) === 0x00) {
        const idx = (b1 & 0x3f) * 4;
        r = index[idx]!;
        g = index[idx + 1]!;
        b = index[idx + 2]!;
        a = index[idx + 3]!;
      } else if ((b1 & 0xc0) === 0x40) {
        r = (r + ((b1 >> 4) & 0x03) - 2) & 0xff;
        g = (g + ((b1 >> 2) & 0x03) - 2) & 0xff;
        b = (b + (b1 & 0x03) - 2) & 0xff;
      } else if ((b1 & 0xc0) === 0x80) {
        const b2 = bytes[p++]!;
        const vg = (b1 & 0x3f) - 32;
        r = (r + vg - 8 + ((b2 >> 4) & 0x0f)) & 0xff;
        g = (g + vg) & 0xff;
        b = (b + vg - 8 + (b2 & 0x0f)) & 0xff;
      } else if ((b1 & 0xc0) === 0xc0) {
        run = b1 & 0x3f;
      }
      const idx = ((r * 3 + g * 5 + b * 7 + a * 11) & 63) * 4;
      index[idx] = r;
      index[idx + 1] = g;
      index[idx + 2] = b;
      index[idx + 3] = a;
    }
    const o = px * 4;
    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;
    out[o + 3] = a;
  }

  return makeImageData(width, height, out);
}

// ---------------------------------------------------------------------------
// Farbfeld (FF)
// ---------------------------------------------------------------------------
function decodeFarbfeld(bytes: Uint8Array): ImageData {
  if (bytes.length < 16 || readAscii(bytes, 0, 8) !== "farbfeld") {
    throw new Error("Header Farbfeld tidak valid.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(8, false);
  const height = view.getUint32(12, false);
  ensureDimensions(width, height, "Farbfeld");
  const out = new Uint8ClampedArray(width * height * 4);
  let p = 16;
  for (let i = 0; i < width * height; i++) {
    if (p + 8 > bytes.length) break;
    const o = i * 4;
    out[o] = bytes[p]!;
    out[o + 1] = bytes[p + 2]!;
    out[o + 2] = bytes[p + 4]!;
    out[o + 3] = bytes[p + 6]!;
    p += 8;
  }
  return makeImageData(width, height, out);
}

// ---------------------------------------------------------------------------
// Netpbm Family: PBM (P1/P4), PGM (P2/P5), PPM (P3/P6), PAM (P7), PFM (PF/Pf)
// ---------------------------------------------------------------------------
function readPnmToken(bytes: Uint8Array, state: { pos: number }): string {
  const n = bytes.length;
  while (state.pos < n) {
    const c = bytes[state.pos]!;
    if (c === 35 /* # */) {
      while (state.pos < n && bytes[state.pos] !== 10 && bytes[state.pos] !== 13) state.pos++;
    } else if (c <= 32) {
      state.pos++;
    } else {
      break;
    }
  }
  const start = state.pos;
  while (state.pos < n && bytes[state.pos]! > 32 && bytes[state.pos] !== 35) {
    state.pos++;
  }
  return readAscii(bytes, start, state.pos - start);
}

function skipOneWhitespace(bytes: Uint8Array, state: { pos: number }) {
  if (state.pos < bytes.length && bytes[state.pos]! <= 32) {
    const c = bytes[state.pos]!;
    state.pos++;
    if (c === 13 && state.pos < bytes.length && bytes[state.pos] === 10) state.pos++;
  }
}

function decodePnmOrPfm(bytes: Uint8Array): ImageData {
  const state = { pos: 0 };
  const magic = readPnmToken(bytes, state);

  if (magic === "PF" || magic === "Pf") {
    const width = Number(readPnmToken(bytes, state));
    const height = Number(readPnmToken(bytes, state));
    const scale = Number(readPnmToken(bytes, state));
    ensureDimensions(width, height, "PFM");
    skipOneWhitespace(bytes, state);
    const littleEndian = scale < 0;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const channels = magic === "PF" ? 3 : 1;
    const out = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      const dstY = height - 1 - y; // PFM scanlines are bottom-to-top
      for (let x = 0; x < width; x++) {
        const srcIdx = state.pos + (y * width + x) * channels * 4;
        if (srcIdx + channels * 4 > bytes.length) continue;
        const r = view.getFloat32(srcIdx, littleEndian);
        const g = channels === 3 ? view.getFloat32(srcIdx + 4, littleEndian) : r;
        const b = channels === 3 ? view.getFloat32(srcIdx + 8, littleEndian) : r;
        const o = (dstY * width + x) * 4;
        out[o] = toneMapReinhard(r);
        out[o + 1] = toneMapReinhard(g);
        out[o + 2] = toneMapReinhard(b);
        out[o + 3] = 255;
      }
    }
    return makeImageData(width, height, out);
  }

  if (magic === "P7") {
    let width = 0,
      height = 0,
      depth = 0,
      maxval = 255;
    let tupleType = "";
    while (state.pos < bytes.length) {
      const key = readPnmToken(bytes, state).toUpperCase();
      if (key === "ENDHDR") break;
      if (key === "WIDTH") width = Number(readPnmToken(bytes, state));
      else if (key === "HEIGHT") height = Number(readPnmToken(bytes, state));
      else if (key === "DEPTH") depth = Number(readPnmToken(bytes, state));
      else if (key === "MAXVAL") maxval = Number(readPnmToken(bytes, state));
      else if (key === "TUPLTYPE") tupleType = readPnmToken(bytes, state).toUpperCase();
      else readPnmToken(bytes, state);
    }
    ensureDimensions(width, height, "PAM");
    skipOneWhitespace(bytes, state);
    const bpc = maxval > 255 ? 2 : 1;
    const scale = 255 / Math.max(1, maxval);
    const out = new Uint8ClampedArray(width * height * 4);
    const sample = (offset: number) =>
      bpc === 2 ? ((bytes[offset]! << 8) | bytes[offset + 1]!) * scale : bytes[offset]! * scale;
    let p = state.pos;
    for (let i = 0; i < width * height; i++) {
      if (p + depth * bpc > bytes.length) break;
      const o = i * 4;
      if (depth === 1) {
        const isBlackWhite = tupleType === "BLACKANDWHITE";
        const v = clampByte(sample(p) * (isBlackWhite ? 255 : 1));
        out[o] = out[o + 1] = out[o + 2] = v;
        out[o + 3] = 255;
      } else if (depth === 2) {
        const v = clampByte(sample(p));
        out[o] = out[o + 1] = out[o + 2] = v;
        out[o + 3] = clampByte(sample(p + bpc));
      } else if (depth === 3) {
        out[o] = clampByte(sample(p));
        out[o + 1] = clampByte(sample(p + bpc));
        out[o + 2] = clampByte(sample(p + bpc * 2));
        out[o + 3] = 255;
      } else {
        out[o] = clampByte(sample(p));
        out[o + 1] = clampByte(sample(p + bpc));
        out[o + 2] = clampByte(sample(p + bpc * 2));
        out[o + 3] = clampByte(sample(p + bpc * 3));
      }
      p += depth * bpc;
    }
    return makeImageData(width, height, out);
  }

  if (!/^P[1-6]$/.test(magic)) {
    throw new Error("Header PNM/PBM/PGM/PPM tidak valid.");
  }
  const width = Number(readPnmToken(bytes, state));
  const height = Number(readPnmToken(bytes, state));
  ensureDimensions(width, height, magic);
  const out = new Uint8ClampedArray(width * height * 4);

  if (magic === "P1") {
    for (let i = 0; i < width * height; i++) {
      let ch = 0;
      while (state.pos < bytes.length) {
        const c = bytes[state.pos++]!;
        if (c === 48 || c === 49) {
          ch = c;
          break;
        }
        if (c === 35) {
          while (state.pos < bytes.length && bytes[state.pos] !== 10) state.pos++;
        }
      }
      const v = ch === 49 ? 0 : 255;
      const o = i * 4;
      out[o] = out[o + 1] = out[o + 2] = v;
      out[o + 3] = 255;
    }
    return makeImageData(width, height, out);
  }

  if (magic === "P4") {
    skipOneWhitespace(bytes, state);
    const rowBytes = Math.ceil(width / 8);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const byte = bytes[state.pos + y * rowBytes + (x >> 3)] ?? 0;
        const bit = (byte >> (7 - (x & 7))) & 1;
        const v = bit ? 0 : 255;
        const o = (y * width + x) * 4;
        out[o] = out[o + 1] = out[o + 2] = v;
        out[o + 3] = 255;
      }
    }
    return makeImageData(width, height, out);
  }

  const maxval = Number(readPnmToken(bytes, state));
  const scale = 255 / Math.max(1, maxval);

  if (magic === "P2") {
    for (let i = 0; i < width * height; i++) {
      const v = clampByte(Number(readPnmToken(bytes, state)) * scale);
      const o = i * 4;
      out[o] = out[o + 1] = out[o + 2] = v;
      out[o + 3] = 255;
    }
  } else if (magic === "P3") {
    for (let i = 0; i < width * height; i++) {
      const o = i * 4;
      out[o] = clampByte(Number(readPnmToken(bytes, state)) * scale);
      out[o + 1] = clampByte(Number(readPnmToken(bytes, state)) * scale);
      out[o + 2] = clampByte(Number(readPnmToken(bytes, state)) * scale);
      out[o + 3] = 255;
    }
  } else if (magic === "P5") {
    skipOneWhitespace(bytes, state);
    const bpc = maxval > 255 ? 2 : 1;
    let p = state.pos;
    for (let i = 0; i < width * height; i++) {
      const val =
        bpc === 2 ? ((bytes[p] ?? 0) << 8) | (bytes[p + 1] ?? 0) : (bytes[p] ?? 0);
      const v = clampByte(val * scale);
      const o = i * 4;
      out[o] = out[o + 1] = out[o + 2] = v;
      out[o + 3] = 255;
      p += bpc;
    }
  } else if (magic === "P6") {
    skipOneWhitespace(bytes, state);
    const bpc = maxval > 255 ? 2 : 1;
    let p = state.pos;
    const rd = (off: number) =>
      bpc === 2 ? ((bytes[off] ?? 0) << 8) | (bytes[off + 1] ?? 0) : (bytes[off] ?? 0);
    for (let i = 0; i < width * height; i++) {
      const o = i * 4;
      out[o] = clampByte(rd(p) * scale);
      out[o + 1] = clampByte(rd(p + bpc) * scale);
      out[o + 2] = clampByte(rd(p + bpc * 2) * scale);
      out[o + 3] = 255;
      p += bpc * 3;
    }
  }
  return makeImageData(width, height, out);
}

// ---------------------------------------------------------------------------
// TGA (Uncompressed & RLE Truecolor, Grayscale, Color-mapped)
// ---------------------------------------------------------------------------
function decodeTga(bytes: Uint8Array): ImageData {
  if (bytes.length < 18) throw new Error("Header TGA tidak valid.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const idLen = bytes[0]!;
  const colorMapType = bytes[1]!;
  const imageType = bytes[2]!;
  const colorMapLen = view.getUint16(5, true);
  const colorMapDepth = bytes[7]!;
  const width = view.getUint16(12, true);
  const height = view.getUint16(14, true);
  const bpp = bytes[16]!;
  const desc = bytes[17]!;
  ensureDimensions(width, height, "TGA");

  let p = 18 + idLen;
  const palette: Uint8Array[] = [];
  if (colorMapType === 1 && colorMapLen > 0) {
    const entrySize = Math.ceil(colorMapDepth / 8);
    for (let i = 0; i < colorMapLen; i++) {
      palette.push(bytes.subarray(p, p + entrySize));
      p += entrySize;
    }
  }

  const pixelBytes = Math.ceil(bpp / 8);
  const total = width * height;
  const raw = new Uint8Array(total * pixelBytes);
  const isRle = imageType >= 9 && imageType <= 11;

  if (!isRle) {
    raw.set(bytes.subarray(p, Math.min(bytes.length, p + raw.length)));
  } else {
    let written = 0;
    while (written < total && p < bytes.length) {
      const hdr = bytes[p++]!;
      const count = (hdr & 0x7f) + 1;
      if (hdr & 0x80) {
        const px = bytes.subarray(p, p + pixelBytes);
        p += pixelBytes;
        for (let i = 0; i < count && written < total; i++) {
          raw.set(px, written * pixelBytes);
          written++;
        }
      } else {
        const n = Math.min(count, total - written);
        raw.set(bytes.subarray(p, p + n * pixelBytes), written * pixelBytes);
        p += n * pixelBytes;
        written += n;
      }
    }
  }

  const out = new Uint8ClampedArray(total * 4);
  const originTop = (desc & 0x20) !== 0;
  const originRight = (desc & 0x10) !== 0;

  const readColor = (buf: Uint8Array, off: number, depth: number): [number, number, number, number] => {
    if (depth === 32) return [buf[off + 2] ?? 0, buf[off + 1] ?? 0, buf[off] ?? 0, buf[off + 3] ?? 255];
    if (depth === 24) return [buf[off + 2] ?? 0, buf[off + 1] ?? 0, buf[off] ?? 0, 255];
    if (depth === 16 || depth === 15) {
      const v = (buf[off] ?? 0) | ((buf[off + 1] ?? 0) << 8);
      return [((v >> 10) & 31) * 8, ((v >> 5) & 31) * 8, (v & 31) * 8, 255];
    }
    const g = buf[off] ?? 0;
    return [g, g, g, 255];
  };

  for (let y = 0; y < height; y++) {
    const dy = originTop ? y : height - 1 - y;
    for (let x = 0; x < width; x++) {
      const dx = originRight ? width - 1 - x : x;
      const si = (y * width + x) * pixelBytes;
      let rgba: [number, number, number, number];
      if (imageType === 1 || imageType === 9) {
        const idx = raw[si] ?? 0;
        const entry = palette[idx];
        rgba = entry ? readColor(entry, 0, colorMapDepth) : [0, 0, 0, 255];
      } else if (imageType === 3 || imageType === 11) {
        const g = raw[si] ?? 0;
        rgba = [g, g, g, pixelBytes === 2 ? (raw[si + 1] ?? 255) : 255];
      } else {
        rgba = readColor(raw, si, bpp);
      }
      const o = (dy * width + dx) * 4;
      out[o] = rgba[0];
      out[o + 1] = rgba[1];
      out[o + 2] = rgba[2];
      out[o + 3] = rgba[3];
    }
  }
  return makeImageData(width, height, out);
}

// ---------------------------------------------------------------------------
// PCX (1/4/8-bit palette & 24-bit planar RGB)
// ---------------------------------------------------------------------------
function decodePcx(bytes: Uint8Array): ImageData {
  if (bytes.length < 128 || bytes[0] !== 0x0a || bytes[2] !== 1) {
    throw new Error("Header PCX tidak valid.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const bpp = bytes[3]!;
  const xMin = view.getUint16(4, true);
  const yMin = view.getUint16(6, true);
  const xMax = view.getUint16(8, true);
  const yMax = view.getUint16(10, true);
  const width = xMax - xMin + 1;
  const height = yMax - yMin + 1;
  const nPlanes = bytes[65]!;
  const bytesPerLine = view.getUint16(66, true);
  ensureDimensions(width, height, "PCX");

  const scanLen = nPlanes * bytesPerLine;
  const decoded = new Uint8Array(scanLen * height);
  let p = 128;
  let w = 0;
  while (w < decoded.length && p < bytes.length) {
    const val = bytes[p++]!;
    if ((val & 0xc0) === 0xc0) {
      const count = val & 0x3f;
      const data = bytes[p++] ?? 0;
      for (let i = 0; i < count && w < decoded.length; i++) decoded[w++] = data;
    } else {
      decoded[w++] = val;
    }
  }

  let pal = bytes.subarray(16, 64);
  if (bpp === 8 && nPlanes === 1 && bytes.length >= 769 && bytes[bytes.length - 769] === 0x0c) {
    pal = bytes.subarray(bytes.length - 768);
  }

  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = y * scanLen;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (bpp === 8 && nPlanes === 3) {
        out[o] = decoded[row + x]!;
        out[o + 1] = decoded[row + bytesPerLine + x]!;
        out[o + 2] = decoded[row + bytesPerLine * 2 + x]!;
        out[o + 3] = 255;
      } else if (bpp === 8 && nPlanes === 4) {
        out[o] = decoded[row + x]!;
        out[o + 1] = decoded[row + bytesPerLine + x]!;
        out[o + 2] = decoded[row + bytesPerLine * 2 + x]!;
        out[o + 3] = decoded[row + bytesPerLine * 3 + x]!;
      } else if (bpp === 8 && nPlanes === 1) {
        const idx = decoded[row + x]! * 3;
        out[o] = pal[idx] ?? 0;
        out[o + 1] = pal[idx + 1] ?? 0;
        out[o + 2] = pal[idx + 2] ?? 0;
        out[o + 3] = 255;
      } else if (bpp === 1) {
        let idx = 0;
        for (let pl = 0; pl < nPlanes; pl++) {
          const bit = (decoded[row + pl * bytesPerLine + (x >> 3)]! >> (7 - (x & 7))) & 1;
          idx |= bit << pl;
        }
        if (nPlanes === 1) {
          const v = idx ? 255 : 0;
          out[o] = out[o + 1] = out[o + 2] = v;
        } else {
          out[o] = pal[idx * 3] ?? 0;
          out[o + 1] = pal[idx * 3 + 1] ?? 0;
          out[o + 2] = pal[idx * 3 + 2] ?? 0;
        }
        out[o + 3] = 255;
      } else {
        throw new Error(`Varian PCX (${bpp}bpp, ${nPlanes} plane) belum didukung.`);
      }
    }
  }
  return makeImageData(width, height, out);
}

// ---------------------------------------------------------------------------
// XBM (X BitMap)
// ---------------------------------------------------------------------------
function decodeXbm(bytes: Uint8Array): ImageData {
  const text = new TextDecoder("utf-8").decode(bytes);
  const wMatch = text.match(/#define\s+\S+_width\s+(\d+)/);
  const hMatch = text.match(/#define\s+\S+_height\s+(\d+)/);
  if (!wMatch || !hMatch) throw new Error("Dimensi XBM tidak ditemukan.");
  const width = Number(wMatch[1]);
  const height = Number(hMatch[1]);
  ensureDimensions(width, height, "XBM");

  const braceMatch = text.match(/\{([\s\S]*?)\}/);
  if (!braceMatch) throw new Error("Data bitmap XBM tidak ditemukan.");
  const vals = braceMatch[1]!.match(/0x[0-9a-fA-F]+|\d+/g) ?? [];
  const data = vals.map((v) => (v.startsWith("0x") || v.startsWith("0X") ? parseInt(v, 16) : parseInt(v, 10)));
  const rowBytes = Math.ceil(width / 8);
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const byte = data[y * rowBytes + (x >> 3)] ?? 0;
      const bit = (byte >> (x & 7)) & 1; // XBM is LSB-first
      const v = bit ? 0 : 255;
      const o = (y * width + x) * 4;
      out[o] = out[o + 1] = out[o + 2] = v;
      out[o + 3] = 255;
    }
  }
  return makeImageData(width, height, out);
}

// ---------------------------------------------------------------------------
// XPM (X PixMap)
// ---------------------------------------------------------------------------
function parseXpmColor(color: string): [number, number, number, number] {
  const c = color.trim().toLowerCase();
  if (c === "none" || c === "transparent") return [0, 0, 0, 0];
  if (c.startsWith("#")) {
    const hex = c.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0]! + hex[0]!, 16),
        parseInt(hex[1]! + hex[1]!, 16),
        parseInt(hex[2]! + hex[2]!, 16),
        255,
      ];
    }
    if (hex.length === 6 || hex.length === 8) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
        255,
      ];
    }
    if (hex.length === 12) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(4, 6), 16),
        parseInt(hex.slice(8, 10), 16),
        255,
      ];
    }
  }
  const named: Record<string, [number, number, number, number]> = {
    black: [0, 0, 0, 255],
    white: [255, 255, 255, 255],
    red: [255, 0, 0, 255],
    green: [0, 128, 0, 255],
    blue: [0, 0, 255, 255],
    yellow: [255, 255, 0, 255],
    cyan: [0, 255, 255, 255],
    magenta: [255, 0, 255, 255],
    gray: [128, 128, 128, 255],
    grey: [128, 128, 128, 255],
  };
  return named[c] ?? [0, 0, 0, 255];
}

function decodeXpm(bytes: Uint8Array): ImageData {
  const text = new TextDecoder("utf-8").decode(bytes);
  const strings = Array.from(text.matchAll(/"([^"]*)"/g), (m) => m[1]!);
  if (strings.length < 2) throw new Error("Data XPM tidak valid.");
  const header = strings[0]!.trim().split(/\s+/).map(Number);
  const [width = 0, height = 0, numColors = 0, cpp = 1] = header;
  ensureDimensions(width, height, "XPM");

  const palette = new Map<string, [number, number, number, number]>();
  for (let i = 0; i < numColors; i++) {
    const line = strings[1 + i];
    if (!line) continue;
    const key = line.slice(0, cpp);
    const rest = line.slice(cpp).trim();
    const colorMatch = rest.match(/\bc\s+(\S+)/i) ?? rest.match(/\bg\s+(\S+)/i) ?? rest.match(/\bm\s+(\S+)/i);
    palette.set(key, parseXpmColor(colorMatch ? colorMatch[1]! : "#000000"));
  }

  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = strings[1 + numColors + y] ?? "";
    for (let x = 0; x < width; x++) {
      const sym = row.slice(x * cpp, x * cpp + cpp);
      const rgba = palette.get(sym) ?? [0, 0, 0, 255];
      const o = (y * width + x) * 4;
      out[o] = rgba[0];
      out[o + 1] = rgba[1];
      out[o + 2] = rgba[2];
      out[o + 3] = rgba[3];
    }
  }
  return makeImageData(width, height, out);
}

// ---------------------------------------------------------------------------
// HDR (Radiance RGBE)
// ---------------------------------------------------------------------------
function decodeHdr(bytes: Uint8Array): ImageData {
  let pos = 0;
  let line = "";
  while (pos < bytes.length) {
    const start = pos;
    while (pos < bytes.length && bytes[pos] !== 10) pos++;
    line = readAscii(bytes, start, pos - start).replace(/\r$/, "");
    pos++;
    if (line === "") break;
  }
  const resStart = pos;
  while (pos < bytes.length && bytes[pos] !== 10) pos++;
  const resLine = readAscii(bytes, resStart, pos - resStart).replace(/\r$/, "");
  pos++;

  const m = resLine.match(/-Y\s+(\d+)\s+\+X\s+(\d+)/i) ?? resLine.match(/\+Y\s+(\d+)\s+\+X\s+(\d+)/i);
  if (!m) throw new Error("Dimensi Radiance HDR tidak valid.");
  const height = Number(m[1]);
  const width = Number(m[2]);
  ensureDimensions(width, height, "HDR");

  const rgbe = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    if (pos + 4 > bytes.length) break;
    const rowOff = y * width * 4;
    const b0 = bytes[pos]!,
      b1 = bytes[pos + 1]!,
      b2 = bytes[pos + 2]!,
      b3 = bytes[pos + 3]!;
    if (width >= 8 && width <= 0x7fff && b0 === 2 && b1 === 2 && ((b2 << 8) | b3) === width) {
      pos += 4;
      for (let ch = 0; ch < 4; ch++) {
        let x = 0;
        while (x < width && pos < bytes.length) {
          let count = bytes[pos++]!;
          if (count > 128) {
            count -= 128;
            const val = bytes[pos++] ?? 0;
            for (let i = 0; i < count && x < width; i++) {
              rgbe[rowOff + x * 4 + ch] = val;
              x++;
            }
          } else {
            for (let i = 0; i < count && x < width; i++) {
              rgbe[rowOff + x * 4 + ch] = bytes[pos++] ?? 0;
              x++;
            }
          }
        }
      }
    } else {
      const len = width * 4;
      rgbe.set(bytes.subarray(pos, pos + len), rowOff);
      pos += len;
    }
  }

  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    const e = rgbe[o + 3]!;
    if (e === 0) {
      out[o + 3] = 255;
      continue;
    }
    const f = Math.pow(2, e - 128 - 8);
    out[o] = toneMapReinhard(rgbe[o]! * f);
    out[o + 1] = toneMapReinhard(rgbe[o + 1]! * f);
    out[o + 2] = toneMapReinhard(rgbe[o + 2]! * f);
    out[o + 3] = 255;
  }
  return makeImageData(width, height, out);
}

// ---------------------------------------------------------------------------
// Sun Raster (RAS)
// ---------------------------------------------------------------------------
function decodeSunRaster(bytes: Uint8Array): ImageData {
  if (bytes.length < 32) throw new Error("Header Sun Raster tidak valid.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, false) !== 0x59a66a95) {
    throw new Error("Magic number Sun Raster tidak cocok.");
  }
  const width = view.getUint32(4, false);
  const height = view.getUint32(8, false);
  const depth = view.getUint32(12, false);
  const type = view.getUint32(20, false);
  const mapType = view.getUint32(24, false);
  const mapLen = view.getUint32(28, false);
  ensureDimensions(width, height, "RAS");

  let p = 32;
  const cmap = mapType === 1 ? bytes.subarray(p, p + mapLen) : null;
  p += mapLen;

  const rowBytes = Math.ceil((width * depth) / 16) * 2;
  const expected = rowBytes * height;
  let data: Uint8Array;

  if (type === 2 /* RLE */) {
    data = new Uint8Array(expected);
    let w = 0;
    while (w < expected && p < bytes.length) {
      const b = bytes[p++]!;
      if (b === 0x80) {
        const count = bytes[p++]!;
        if (count === 0) {
          data[w++] = 0x80;
        } else {
          const val = bytes[p++] ?? 0;
          for (let i = 0; i <= count && w < expected; i++) data[w++] = val;
        }
      } else {
        data[w++] = b;
      }
    }
  } else {
    data = bytes.subarray(p, p + expected);
  }

  const out = new Uint8ClampedArray(width * height * 4);
  const planeSize = cmap ? Math.floor(cmap.length / 3) : 0;
  for (let y = 0; y < height; y++) {
    const row = y * rowBytes;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (depth === 8) {
        const idx = data[row + x] ?? 0;
        if (cmap && planeSize > 0) {
          out[o] = cmap[idx] ?? idx;
          out[o + 1] = cmap[planeSize + idx] ?? idx;
          out[o + 2] = cmap[planeSize * 2 + idx] ?? idx;
        } else {
          out[o] = out[o + 1] = out[o + 2] = idx;
        }
        out[o + 3] = 255;
      } else if (depth === 24) {
        const s = row + x * 3;
        const isRgb = type === 3;
        out[o] = isRgb ? (data[s] ?? 0) : (data[s + 2] ?? 0);
        out[o + 1] = data[s + 1] ?? 0;
        out[o + 2] = isRgb ? (data[s + 2] ?? 0) : (data[s] ?? 0);
        out[o + 3] = 255;
      } else if (depth === 32) {
        const s = row + x * 4;
        const isRgb = type === 3;
        out[o] = isRgb ? (data[s + 1] ?? 0) : (data[s + 3] ?? 0);
        out[o + 1] = data[s + 2] ?? 0;
        out[o + 2] = isRgb ? (data[s + 3] ?? 0) : (data[s + 1] ?? 0);
        out[o + 3] = 255;
      } else if (depth === 1) {
        const bit = ((data[row + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1;
        const v = bit ? 0 : 255;
        out[o] = out[o + 1] = out[o + 2] = v;
        out[o + 3] = 255;
      }
    }
  }
  return makeImageData(width, height, out);
}

// ---------------------------------------------------------------------------
// SGI (RGB / RGBA / BW)
// ---------------------------------------------------------------------------
function decodeSgi(bytes: Uint8Array): ImageData {
  if (bytes.length < 512) throw new Error("Header SGI tidak valid.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(0, false) !== 474) throw new Error("Magic number SGI tidak cocok.");
  const storage = bytes[2]!;
  const bpc = bytes[3]!;
  const width = view.getUint16(6, false);
  const height = view.getUint16(8, false);
  const zsize = view.getUint16(10, false);
  ensureDimensions(width, height, "SGI");

  const channels = Math.min(4, zsize);
  const planes = Array.from({ length: channels }, () => new Uint8Array(width * height));

  if (storage === 0) {
    let p = 512;
    for (let z = 0; z < channels; z++) {
      for (let i = 0; i < width * height; i++) {
        planes[z]![i] = bpc === 2 ? (bytes[p] ?? 0) : (bytes[p] ?? 0);
        p += bpc;
      }
    }
  } else {
    const tableLen = height * zsize;
    for (let z = 0; z < channels; z++) {
      for (let y = 0; y < height; y++) {
        const startOffset = view.getUint32(512 + (z * height + y) * 4, false);
        let p = startOffset;
        let x = 0;
        while (x < width && p < bytes.length) {
          const pixel = bpc === 2 ? ((bytes[p] ?? 0) << 8) | (bytes[p + 1] ?? 0) : (bytes[p] ?? 0);
          p += bpc;
          const count = pixel & 0x7f;
          if (count === 0) break;
          if (pixel & 0x80) {
            for (let i = 0; i < count && x < width; i++) {
              planes[z]![y * width + x] = bytes[p] ?? 0;
              p += bpc;
              x++;
            }
          } else {
            const val = bytes[p] ?? 0;
            p += bpc;
            for (let i = 0; i < count && x < width; i++) {
              planes[z]![y * width + x] = val;
              x++;
            }
          }
        }
      }
    }
    void tableLen;
  }

  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = height - 1 - y; // SGI is bottom-to-top
    for (let x = 0; x < width; x++) {
      const si = sy * width + x;
      const o = (y * width + x) * 4;
      if (channels === 1) {
        const v = planes[0]![si]!;
        out[o] = out[o + 1] = out[o + 2] = v;
        out[o + 3] = 255;
      } else {
        out[o] = planes[0]![si]!;
        out[o + 1] = planes[1]![si]!;
        out[o + 2] = planes[2]![si]!;
        out[o + 3] = channels === 4 ? planes[3]![si]! : 255;
      }
    }
  }
  return makeImageData(width, height, out);
}

// ---------------------------------------------------------------------------
// IFF / ILBM (Planar bitplanes + CMAP)
// ---------------------------------------------------------------------------
function decodeIlbm(bytes: Uint8Array): ImageData {
  if (bytes.length < 12 || readAscii(bytes, 0, 4) !== "FORM") {
    throw new Error("Header IFF/ILBM tidak valid.");
  }
  const formType = readAscii(bytes, 8, 4);
  if (formType !== "ILBM" && formType !== "PBM ") {
    throw new Error(`Tipe IFF "${formType}" belum didukung.`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0,
    height = 0,
    nPlanes = 0,
    compression = 0;
  let cmap: Uint8Array | null = null;
  let body: Uint8Array | null = null;
  let p = 12;

  while (p + 8 <= bytes.length) {
    const id = readAscii(bytes, p, 4);
    const size = view.getUint32(p + 4, false);
    const start = p + 8;
    const end = Math.min(bytes.length, start + size);
    if (id === "BMHD" && size >= 11) {
      width = view.getUint16(start, false);
      height = view.getUint16(start + 2, false);
      nPlanes = bytes[start + 8]!;
      compression = bytes[start + 10]!;
    } else if (id === "CMAP") {
      cmap = bytes.subarray(start, end);
    } else if (id === "BODY") {
      body = bytes.subarray(start, end);
    }
    p = start + size + (size & 1);
  }
  if (!body || !width || !height) throw new Error("Chunk BMHD/BODY pada IFF/ILBM tidak lengkap.");
  ensureDimensions(width, height, "IFF/ILBM");

  const rowBytes = Math.ceil(width / 16) * 2;
  const unpackedLen =
    formType === "PBM " ? Math.ceil(width / 2) * 2 * height : rowBytes * nPlanes * height;
  let raw: Uint8Array;
  if (compression === 1 /* ByteRun1 */) {
    raw = new Uint8Array(unpackedLen);
    let r = 0,
      w = 0;
    while (r < body.length && w < unpackedLen) {
      let n = body[r++]!;
      if (n > 127) n -= 256;
      if (n >= 0) {
        const count = n + 1;
        raw.set(body.subarray(r, r + count), w);
        r += count;
        w += count;
      } else if (n > -128) {
        const count = 1 - n;
        const val = body[r++] ?? 0;
        raw.fill(val, w, w + count);
        w += count;
      }
    }
  } else {
    raw = body;
  }

  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let idx = 0;
      if (formType === "PBM ") {
        idx = raw[y * Math.ceil(width / 2) * 2 + x] ?? 0;
      } else {
        for (let pl = 0; pl < nPlanes; pl++) {
          const byte = raw[(y * nPlanes + pl) * rowBytes + (x >> 3)] ?? 0;
          const bit = (byte >> (7 - (x & 7))) & 1;
          idx |= bit << pl;
        }
      }
      const o = (y * width + x) * 4;
      if (cmap && idx * 3 + 2 < cmap.length) {
        out[o] = cmap[idx * 3]!;
        out[o + 1] = cmap[idx * 3 + 1]!;
        out[o + 2] = cmap[idx * 3 + 2]!;
      } else {
        const scale = nPlanes >= 8 ? 1 : 255 / Math.max(1, (1 << nPlanes) - 1);
        const v = clampByte(idx * scale);
        out[o] = out[o + 1] = out[o + 2] = v;
      }
      out[o + 3] = 255;
    }
  }
  return makeImageData(width, height, out);
}

// ---------------------------------------------------------------------------
// PSD / PSB (Composite image extraction: 8-bit Grayscale, RGB, CMYK)
// ---------------------------------------------------------------------------
function decodePackBitsRow(src: Uint8Array, pos: number, end: number, outLen: number): Uint8Array {
  const out = new Uint8Array(outLen);
  let r = pos,
    w = 0;
  while (r < end && w < outLen) {
    let n = src[r++]!;
    if (n > 127) n -= 256;
    if (n >= 0) {
      const count = n + 1;
      for (let i = 0; i < count && r < end && w < outLen; i++) out[w++] = src[r++]!;
    } else if (n > -128) {
      const count = 1 - n;
      const val = src[r++] ?? 0;
      for (let i = 0; i < count && w < outLen; i++) out[w++] = val;
    }
  }
  return out;
}

function decodePsd(bytes: Uint8Array): ImageData {
  if (bytes.length < 26 || readAscii(bytes, 0, 4) !== "8BPS") {
    throw new Error("Header PSD/PSB tidak valid.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(4, false); // 1 = PSD, 2 = PSB
  if (version !== 1 && version !== 2) throw new Error(`Versi PSD/PSB (${version}) tidak didukung.`);
  const channels = view.getUint16(12, false);
  const height = view.getUint32(14, false);
  const width = view.getUint32(18, false);
  const depth = view.getUint16(22, false);
  const colorMode = view.getUint16(24, false); // 1=Gray, 3=RGB, 4=CMYK
  ensureDimensions(width, height, version === 2 ? "PSB" : "PSD");
  if (depth !== 8) {
    throw new Error(`PSD/PSB dengan kedalaman ${depth}-bit belum didukung oleh decoder bawaan (gunakan 8-bit).`);
  }

  let p = 26;
  const colorDataLen = view.getUint32(p, false);
  p += 4 + colorDataLen;
  const resourcesLen = view.getUint32(p, false);
  p += 4 + resourcesLen;
  const layerLen =
    version === 2
      ? Number(view.getBigUint64(p, false))
      : view.getUint32(p, false);
  p += (version === 2 ? 8 : 4) + layerLen;
  if (p + 2 > bytes.length) throw new Error("Data komposit PSD/PSB tidak ditemukan.");

  const compression = view.getUint16(p, false);
  p += 2;
  const numCh = Math.min(channels, 4);
  const planeData = Array.from({ length: numCh }, () => new Uint8Array(width * height));

  if (compression === 0 /* Raw */) {
    for (let c = 0; c < numCh; c++) {
      const len = width * height;
      planeData[c]!.set(bytes.subarray(p, Math.min(bytes.length, p + len)));
      p += len;
    }
  } else if (compression === 1 /* PackBits RLE */) {
    const countSize = version === 2 ? 4 : 2;
    const rowCounts: number[] = [];
    for (let i = 0; i < channels * height; i++) {
      rowCounts.push(countSize === 4 ? view.getUint32(p, false) : view.getUint16(p, false));
      p += countSize;
    }
    for (let c = 0; c < channels; c++) {
      for (let y = 0; y < height; y++) {
        const len = rowCounts[c * height + y] ?? 0;
        if (c < numCh) {
          const row = decodePackBitsRow(bytes, p, Math.min(bytes.length, p + len), width);
          planeData[c]!.set(row, y * width);
        }
        p += len;
      }
    }
  } else {
    throw new Error(`Kompresi PSD/PSB (${compression}) belum didukung oleh decoder bawaan.`);
  }

  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    if (colorMode === 1 /* Grayscale */) {
      const g = planeData[0]![i]!;
      out[o] = out[o + 1] = out[o + 2] = g;
      out[o + 3] = numCh >= 2 ? planeData[1]![i]! : 255;
    } else if (colorMode === 4 /* CMYK */ && numCh >= 4) {
      const c = planeData[0]![i]! / 255;
      const m = planeData[1]![i]! / 255;
      const y = planeData[2]![i]! / 255;
      const k = planeData[3]![i]! / 255;
      out[o] = clampByte(255 * c * k);
      out[o + 1] = clampByte(255 * m * k);
      out[o + 2] = clampByte(255 * y * k);
      out[o + 3] = 255;
    } else {
      out[o] = planeData[0]![i]!;
      out[o + 1] = numCh >= 2 ? planeData[1]![i]! : planeData[0]![i]!;
      out[o + 2] = numCh >= 3 ? planeData[2]![i]! : planeData[0]![i]!;
      out[o + 3] = numCh >= 4 ? planeData[3]![i]! : 255;
    }
  }
  return makeImageData(width, height, out);
}

// ---------------------------------------------------------------------------
// FITS (2D Grayscale with linear min/max stretch)
// ---------------------------------------------------------------------------
function decodeFits(bytes: Uint8Array): ImageData {
  let width = 0,
    height = 0,
    bitpix = 0;
  let pos = 0;
  let foundEnd = false;
  while (pos + 2880 <= bytes.length && !foundEnd) {
    for (let i = 0; i < 36; i++) {
      const card = readAscii(bytes, pos + i * 80, 80);
      const key = card.slice(0, 8).trim();
      const val = card.slice(10).split("/")[0]?.trim() ?? "";
      if (key === "BITPIX") bitpix = Number(val);
      else if (key === "NAXIS1") width = Number(val);
      else if (key === "NAXIS2") height = Number(val);
      else if (key === "END") {
        foundEnd = true;
        break;
      }
    }
    pos += 2880;
  }
  ensureDimensions(width, height, "FITS");
  const total = width * height;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = new Float64Array(total);
  let min = Infinity,
    max = -Infinity;

  const stride = Math.abs(bitpix) / 8;
  for (let i = 0; i < total; i++) {
    const off = pos + i * stride;
    if (off + stride > bytes.length) break;
    let v = 0;
    if (bitpix === 8) v = bytes[off]!;
    else if (bitpix === 16) v = view.getInt16(off, false);
    else if (bitpix === 32) v = view.getInt32(off, false);
    else if (bitpix === -32) v = view.getFloat32(off, false);
    else if (bitpix === -64) v = view.getFloat64(off, false);
    else throw new Error(`BITPIX FITS (${bitpix}) tidak didukung.`);
    samples[i] = v;
    if (Number.isFinite(v)) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  const range = max > min ? max - min : 1;
  const out = new Uint8ClampedArray(total * 4);
  for (let y = 0; y < height; y++) {
    const sy = height - 1 - y;
    for (let x = 0; x < width; x++) {
      const val = samples[sy * width + x]!;
      const g = Number.isFinite(val) ? clampByte(((val - min) / range) * 255) : 0;
      const o = (y * width + x) * 4;
      out[o] = out[o + 1] = out[o + 2] = g;
      out[o + 3] = 255;
    }
  }
  return makeImageData(width, height, out);
}

// ---------------------------------------------------------------------------
// DPX (8/10/16-bit RGB/Gray) & CIN (Cineon 10-bit RGB)
// ---------------------------------------------------------------------------
function decodeDpx(bytes: Uint8Array): ImageData {
  if (bytes.length < 2048) throw new Error("Header DPX tidak valid.");
  const magic = readAscii(bytes, 0, 4);
  const le = magic === "XPDS";
  if (magic !== "SDPX" && magic !== "XPDS") throw new Error("Magic number DPX tidak valid.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dataOffset = view.getUint32(4, le);
  const width = view.getUint32(772, le);
  const height = view.getUint32(776, le);
  const descriptor = bytes[800]!;
  const bitDepth = bytes[803]!;
  ensureDimensions(width, height, "DPX");

  const out = new Uint8ClampedArray(width * height * 4);
  let p = dataOffset;
  if (bitDepth === 8) {
    const isRgb = descriptor === 50 || descriptor === 51;
    const ch = descriptor === 51 ? 4 : isRgb ? 3 : 1;
    for (let i = 0; i < width * height; i++) {
      if (p + ch > bytes.length) break;
      const o = i * 4;
      if (ch === 1) {
        const g = bytes[p]!;
        out[o] = out[o + 1] = out[o + 2] = g;
        out[o + 3] = 255;
      } else {
        out[o] = bytes[p]!;
        out[o + 1] = bytes[p + 1]!;
        out[o + 2] = bytes[p + 2]!;
        out[o + 3] = ch === 4 ? bytes[p + 3]! : 255;
      }
      p += ch;
    }
    return makeImageData(width, height, out);
  }
  if (bitDepth === 10) {
    for (let i = 0; i < width * height; i++) {
      if (p + 4 > bytes.length) break;
      const word = view.getUint32(p, le);
      const o = i * 4;
      out[o] = clampByte(((word >>> 22) & 0x3ff) / 4);
      out[o + 1] = clampByte(((word >>> 12) & 0x3ff) / 4);
      out[o + 2] = clampByte(((word >>> 2) & 0x3ff) / 4);
      out[o + 3] = 255;
      p += 4;
    }
    return makeImageData(width, height, out);
  }
  if (bitDepth === 16) {
    const isRgb = descriptor === 50 || descriptor === 51;
    const ch = descriptor === 51 ? 4 : isRgb ? 3 : 1;
    for (let i = 0; i < width * height; i++) {
      if (p + ch * 2 > bytes.length) break;
      const o = i * 4;
      if (ch === 1) {
        const g = Math.round(view.getUint16(p, le) / 257);
        out[o] = out[o + 1] = out[o + 2] = g;
        out[o + 3] = 255;
      } else {
        out[o] = Math.round(view.getUint16(p, le) / 257);
        out[o + 1] = Math.round(view.getUint16(p + 2, le) / 257);
        out[o + 2] = Math.round(view.getUint16(p + 4, le) / 257);
        out[o + 3] = ch === 4 ? Math.round(view.getUint16(p + 6, le) / 257) : 255;
      }
      p += ch * 2;
    }
    return makeImageData(width, height, out);
  }
  throw new Error(`Bit depth DPX (${bitDepth}) belum didukung.`);
}

function decodeCineon(bytes: Uint8Array): ImageData {
  if (bytes.length < 2048) throw new Error("Header Cineon tidak valid.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, false);
  const le = magic === 0xd75f2a80;
  if (magic !== 0x802a5fd7 && !le) throw new Error("Magic number Cineon tidak valid.");
  const dataOffset = view.getUint32(4, le);
  const width = view.getUint32(200, le);
  const height = view.getUint32(204, le);
  ensureDimensions(width, height, "CIN");

  const out = new Uint8ClampedArray(width * height * 4);
  let p = dataOffset;
  for (let i = 0; i < width * height; i++) {
    if (p + 4 > bytes.length) break;
    const word = view.getUint32(p, le);
    const o = i * 4;
    out[o] = clampByte(((word >>> 22) & 0x3ff) / 4);
    out[o + 1] = clampByte(((word >>> 12) & 0x3ff) / 4);
    out[o + 2] = clampByte(((word >>> 2) & 0x3ff) / 4);
    out[o + 3] = 255;
    p += 4;
  }
  return makeImageData(width, height, out);
}

// ---------------------------------------------------------------------------
// ICO / CUR container extractor (PNG or uncompressed BMP DIB)
// ---------------------------------------------------------------------------
export function extractBestIcoEntry(bytes: Uint8Array): { pngBlob?: Blob; imageData?: ImageData } {
  if (bytes.length < 6) throw new Error("Header ICO/CUR tidak valid.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(4, true);
  if (count === 0) throw new Error("File ICO/CUR kosong.");

  let bestScore = -1;
  let bestOffset = 0;
  let bestSize = 0;
  for (let i = 0; i < count; i++) {
    const entry = 6 + i * 16;
    if (entry + 16 > bytes.length) break;
    const w = bytes[entry]! || 256;
    const h = bytes[entry + 1]! || 256;
    const size = view.getUint32(entry + 8, true);
    const offset = view.getUint32(entry + 12, true);
    const score = w * h;
    if (score > bestScore && offset + size <= bytes.length) {
      bestScore = score;
      bestOffset = offset;
      bestSize = size;
    }
  }
  const chunk = bytes.subarray(bestOffset, bestOffset + bestSize);
  // Embedded PNG?
  if (chunk.length >= 8 && chunk[0] === 0x89 && chunk[1] === 0x50 && chunk[2] === 0x4e && chunk[3] === 0x47) {
    return { pngBlob: new Blob([chunk.slice()], { type: "image/png" }) };
  }
  // Embedded BMP DIB (height is doubled for XOR + AND masks)
  if (chunk.length >= 40) {
    const dib = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    const headerSize = dib.getUint32(0, true);
    const width = dib.getInt32(4, true);
    const height = Math.abs(dib.getInt32(8, true)) >> 1;
    const bpp = dib.getUint16(14, true);
    if ((bpp === 32 || bpp === 24) && width > 0 && height > 0) {
      ensureDimensions(width, height, "ICO/CUR");
      const out = new Uint8ClampedArray(width * height * 4);
      const stride = Math.ceil((width * bpp) / 32) * 4;
      for (let y = 0; y < height; y++) {
        const sy = height - 1 - y;
        for (let x = 0; x < width; x++) {
          const s = headerSize + sy * stride + x * (bpp / 8);
          const o = (y * width + x) * 4;
          out[o] = chunk[s + 2] ?? 0;
          out[o + 1] = chunk[s + 1] ?? 0;
          out[o + 2] = chunk[s] ?? 0;
          out[o + 3] = bpp === 32 ? (chunk[s + 3] ?? 255) : 255;
        }
      }
      return { imageData: makeImageData(width, height, out) };
    }
  }
  throw new Error("Entri ICO/CUR tidak dapat dibaca.");
}

// ---------------------------------------------------------------------------
// SVGZ (gzipped SVG) decompression helper
// ---------------------------------------------------------------------------
export async function decompressSvgz(file: File): Promise<Blob> {
  if (typeof DecompressionStream !== "function") {
    throw new Error("Browser ini belum mendukung dekompresi SVGZ.");
  }
  const stream = file.stream().pipeThrough(new DecompressionStream("gzip"));
  const text = await new Response(stream).text();
  return new Blob([text], { type: "image/svg+xml;charset=utf-8" });
}

// ---------------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------------
export function decodeWithBuiltinDecoder(ext: string, bytes: Uint8Array): ImageData | null {
  switch (ext) {
    case "qoi":
      return decodeQoi(bytes);
    case "ff":
      return decodeFarbfeld(bytes);
    case "pbm":
    case "pgm":
    case "ppm":
    case "pnm":
    case "pam":
    case "pfm":
      return decodePnmOrPfm(bytes);
    case "tga":
    case "icb":
    case "vda":
    case "vst":
      return decodeTga(bytes);
    case "pcx":
      return decodePcx(bytes);
    case "xbm":
      return decodeXbm(bytes);
    case "xpm":
      return decodeXpm(bytes);
    case "hdr":
    case "rgbe":
      return decodeHdr(bytes);
    case "ras":
    case "sun":
      return decodeSunRaster(bytes);
    case "sgi":
    case "rgb":
    case "rgba":
    case "bw":
    case "int":
    case "inta":
      return decodeSgi(bytes);
    case "iff":
    case "ilbm":
    case "lbm":
      return decodeIlbm(bytes);
    case "psd":
    case "psb":
      return decodePsd(bytes);
    case "fits":
    case "fit":
    case "fts":
      return decodeFits(bytes);
    case "dpx":
      return decodeDpx(bytes);
    case "cin":
      return decodeCineon(bytes);
    default:
      return null;
  }
}
