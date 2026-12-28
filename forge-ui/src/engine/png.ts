import * as pako from "pako";

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

const SIG = [137, 80, 78, 71, 13, 10, 26, 10];

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcBuf = out.subarray(4, 8 + data.length);
  view.setUint32(8 + data.length, crc32(crcBuf));
  return out;
}

export function encodePng(img: RgbaImage): Uint8Array {
  const { width, height, data } = img;
  const raw = new Uint8Array((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), row + 1);
  }
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width);
  iv.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = pako.deflate(raw);
  const parts = [new Uint8Array(SIG), chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array())];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePng(bytes: Uint8Array): RgbaImage {
  if (bytes.length < 8 || SIG.some((v, i) => bytes[i] !== v)) throw new Error("Not a PNG file.");
  let off = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idat: Uint8Array[] = [];
  let palette: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  while (off + 8 <= bytes.length) {
    const len = new DataView(bytes.buffer, bytes.byteOffset + off, 4).getUint32(0);
    const type = String.fromCharCode(bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]);
    const data = bytes.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
      width = v.getUint32(0);
      height = v.getUint32(4);
      bitDepth = data[8];
      colorType = data[9];
      if (data[12] !== 0) throw new Error("Interlaced PNG is not supported. Save it as a normal PNG.");
    } else if (type === "PLTE") palette = data;
    else if (type === "tRNS") trns = data;
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    off += 12 + len;
  }
  if (bitDepth !== 8) throw new Error("Use an 8-bit PNG.");
  const compressed = new Uint8Array(idat.reduce((n, p) => n + p.length, 0));
  let p = 0;
  for (const part of idat) {
    compressed.set(part, p);
    p += part.length;
  }
  const inflated = pako.inflate(compressed);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 0 ? 1 : colorType === 3 ? 1 : 0;
  if (!channels) throw new Error("Unsupported PNG color type.");
  const stride = width * channels;
  const recon = new Uint8Array(stride * height);
  let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = inflated[src++];
    const row = y * stride;
    const prev = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const raw = inflated[src++];
      const a = x >= channels ? recon[row + x - channels] : 0;
      const b = y > 0 ? recon[prev + x] : 0;
      const c = y > 0 && x >= channels ? recon[prev + x - channels] : 0;
      let val = raw;
      if (filter === 1) val = raw + a;
      else if (filter === 2) val = raw + b;
      else if (filter === 3) val = raw + ((a + b) >> 1);
      else if (filter === 4) val = raw + paeth(a, b, c);
      recon[row + x] = val & 255;
    }
  }
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    let r = 0, g = 0, b = 0, a = 255;
    if (colorType === 6) {
      r = recon[i * 4]; g = recon[i * 4 + 1]; b = recon[i * 4 + 2]; a = recon[i * 4 + 3];
    } else if (colorType === 2) {
      r = recon[i * 3]; g = recon[i * 3 + 1]; b = recon[i * 3 + 2];
    } else if (colorType === 0) {
      r = g = b = recon[i];
    } else if (colorType === 4) {
      r = g = b = recon[i * 2]; a = recon[i * 2 + 1];
    } else if (colorType === 3 && palette) {
      const idx = recon[i];
      r = palette[idx * 3]; g = palette[idx * 3 + 1]; b = palette[idx * 3 + 2];
      a = trns && idx < trns.length ? trns[idx] : 255;
    }
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = a;
  }
  return { width, height, data: out };
}

export function blank(width: number, height: number): RgbaImage {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

export function cloneImage(img: RgbaImage): RgbaImage {
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
}

export function flipHorizontal(img: RgbaImage): RgbaImage {
  const out = blank(img.width, img.height);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const s = (y * img.width + x) * 4;
      const d = (y * img.width + (img.width - 1 - x)) * 4;
      out.data[d] = img.data[s];
      out.data[d + 1] = img.data[s + 1];
      out.data[d + 2] = img.data[s + 2];
      out.data[d + 3] = img.data[s + 3];
    }
  }
  return out;
}

export function resizeNearest(img: RgbaImage, width: number, height: number): RgbaImage {
  const out = blank(width, height);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(img.height - 1, Math.floor((y + 0.5) * img.height / height));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(img.width - 1, Math.floor((x + 0.5) * img.width / width));
      const s = (sy * img.width + sx) * 4;
      const d = (y * width + x) * 4;
      out.data[d] = img.data[s];
      out.data[d + 1] = img.data[s + 1];
      out.data[d + 2] = img.data[s + 2];
      out.data[d + 3] = img.data[s + 3];
    }
  }
  return out;
}

export function cropCell(img: RgbaImage, x: number, y: number, w: number, h: number): RgbaImage {
  const out = blank(w, h);
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const sx = x + xx, sy = y + yy;
      if (sx < 0 || sy < 0 || sx >= img.width || sy >= img.height) continue;
      const s = (sy * img.width + sx) * 4;
      const d = (yy * w + xx) * 4;
      out.data[d] = img.data[s];
      out.data[d + 1] = img.data[s + 1];
      out.data[d + 2] = img.data[s + 2];
      out.data[d + 3] = img.data[s + 3];
    }
  }
  return out;
}

export function blit(dst: RgbaImage, src: RgbaImage, dx: number, dy: number) {
  for (let y = 0; y < src.height; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dst.width) continue;
      const s = (y * src.width + x) * 4;
      if (src.data[s + 3] === 0) continue;
      const d = (ty * dst.width + tx) * 4;
      dst.data[d] = src.data[s];
      dst.data[d + 1] = src.data[s + 1];
      dst.data[d + 2] = src.data[s + 2];
      dst.data[d + 3] = src.data[s + 3];
    }
  }
}

export function removeSolidBackground(img: RgbaImage, tolerance = 36): RgbaImage {
  const out = cloneImage(img);
  const { width: W, height: H, data } = out;
  const border: number[] = [];
  for (let x = 0; x < W; x++) border.push(x, x + (H - 1) * W);
  for (let y = 0; y < H; y++) border.push(y * W, y * W + W - 1);
  let transparent = 0;
  for (const b of border) if (data[b * 4 + 3] < 250) transparent++;
  if (transparent > border.length * 0.2) return out;
  const ch = [0, 1, 2].map((o) => {
    const vals = border.map((b) => data[b * 4 + o]).sort((a, b) => a - b);
    return vals[vals.length >> 1];
  });
  const dist = (i: number) => Math.abs(data[i * 4] - ch[0]) + Math.abs(data[i * 4 + 1] - ch[1]) + Math.abs(data[i * 4 + 2] - ch[2]);
  const seen = new Uint8Array(W * H);
  const stack: number[] = [];
  for (const b of border) if (dist(b) <= tolerance * 3) { seen[b] = 1; stack.push(b); }
  while (stack.length) {
    const i = stack.pop() as number;
    data[i * 4 + 3] = 0;
    const x = i % W, y = (i / W) | 0;
    const next = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
    for (const n of next) if (n >= 0 && !seen[n]) { seen[n] = 1; if (dist(n) <= tolerance * 3) stack.push(n); }
  }
  return out;
}

export function fitToCanvas(img: RgbaImage, width: number, height: number, footPad = 2): RgbaImage {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (img.data[(y * img.width + x) * 4 + 3] > 16) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  const src = x1 < 0 ? img : cropCell(img, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  const maxH = height - footPad - 4;
  const maxW = width - 8;
  const scale = Math.min(maxW / src.width, maxH / src.height, 1.8);
  const nw = Math.max(1, Math.round(src.width * scale));
  const nh = Math.max(1, Math.round(src.height * scale));
  const scaled = resizeNearest(src, nw, nh);
  const out = blank(width, height);
  blit(out, scaled, Math.round((width - nw) / 2), height - footPad - nh);
  return out;
}

export function hasTransparency(img: RgbaImage): boolean {
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] < 250) return true;
  return false;
}

export function looksLikeGrid(img: RgbaImage): boolean {
  return img.width >= 200 && img.height >= 200 && Math.abs(img.width / img.height - 1) < 0.35;
}
