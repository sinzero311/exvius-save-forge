import { blank, blit, cropCell, encodePng, fitToCanvas, flipHorizontal, type RgbaImage } from "./png";

export interface ArtPack {
  files: Record<string, Uint8Array | string>;
  icon: RgbaImage;
  ills: RgbaImage;
}

function setPx(img: RgbaImage, x: number, y: number, r: number, g: number, b: number, a = 255) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const i = (y * img.width + x) * 4;
  img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = a;
}

function rect(img: RgbaImage, x: number, y: number, w: number, h: number, r: number, g: number, b: number) {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) setPx(img, xx, yy, r, g, b);
}

export function placeholderSprite(seed = 1, pose = 0): RgbaImage {
  const img = blank(128, 128);
  const hue = (seed * 47) % 360;
  const col = hsl(hue, 55, 48);
  const dark = hsl(hue, 45, 28);
  const skin = [232, 196, 160] as const;
  const lean = pose === 2 ? -4 : pose === 3 ? 3 : 0;
  const bob = pose === 1 ? -2 : pose === 4 ? -3 : 0;
  const crouch = pose === 5 ? 10 : 0;
  const cx = 70 + lean;
  const feet = 126;
  // legs
  rect(img, cx - 10, feet - 22 + crouch, 7, 20 - crouch, dark[0], dark[1], dark[2]);
  rect(img, cx + 3, feet - 22 + crouch, 7, 20 - crouch, dark[0], dark[1], dark[2]);
  // body
  rect(img, cx - 14, feet - 52 + crouch + bob, 28, 32 - crouch, col[0], col[1], col[2]);
  // head
  rect(img, cx - 10, feet - 74 + crouch + bob, 20, 20, skin[0], skin[1], skin[2]);
  // hair
  rect(img, cx - 11, feet - 78 + crouch + bob, 22, 8, dark[0], dark[1], dark[2]);
  // face toward left
  setPx(img, cx - 6, feet - 66 + crouch + bob, 30, 24, 20);
  setPx(img, cx - 2, feet - 66 + crouch + bob, 30, 24, 20);
  // left-facing arm / weapon
  const armY = feet - 46 + crouch + bob;
  if (pose === 2) rect(img, cx - 34, armY - 2, 22, 5, 210, 210, 220);
  else if (pose === 4) rect(img, cx - 8, armY - 18, 5, 18, 210, 210, 220);
  else rect(img, cx - 26, armY, 14, 5, col[0], col[1], col[2]);
  rect(img, cx + 12, armY + 2, 8, 5, col[0], col[1], col[2]);
  return img;
}

function hsl(h: number, s: number, l: number): [number, number, number] {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

export function placeholderSheet(seed = 1): RgbaImage {
  const sheet = blank(768, 128);
  for (let i = 0; i < 6; i++) blit(sheet, placeholderSprite(seed, i), i * 128, 0);
  return sheet;
}

function scaleDown(img: RgbaImage, maxW: number, maxH: number): RgbaImage {
  const scale = Math.min(maxW / img.width, maxH / img.height, 1);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const out = blank(w, h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.floor((y + 0.5) * img.height / h));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.floor((x + 0.5) * img.width / w));
      const s = (sy * img.width + sx) * 4;
      const d = (y * w + x) * 4;
      out.data[d] = img.data[s];
      out.data[d + 1] = img.data[s + 1];
      out.data[d + 2] = img.data[s + 2];
      out.data[d + 3] = img.data[s + 3];
    }
  }
  return out;
}

function makeIcon(body: RgbaImage): RgbaImage {
  const head = cropCell(body, 0, 0, body.width, Math.max(1, Math.round(body.height * 0.55)));
  const small = scaleDown(head, 52, 34);
  const out = blank(56, 38);
  blit(out, small, Math.round((56 - small.width) / 2), Math.round((38 - small.height) / 2));
  return out;
}

function makeIlls(body: RgbaImage): RgbaImage {
  const small = scaleDown(body, 90, 92);
  const out = blank(96, 96);
  blit(out, small, Math.round((96 - small.width) / 2), 96 - 2 - small.height);
  return out;
}

const ANIMS = ["idle", "atk", "move", "jump", "standby", "magic_standby", "magic_atk", "limit_atk", "dying", "dead", "win_before", "win"] as const;

export function buildArtPack(unitId: string, standing: RgbaImage, sheet: RgbaImage | null, nudgeY = 0): ArtPack {
  const body = fitToCanvas(standing, 128, 128, 2);
  const frames: RgbaImage[] = [];
  if (sheet && sheet.width >= 700 && sheet.height <= 180) {
    const cell = Math.round(sheet.width / 6);
    for (let i = 0; i < 6; i++) frames.push(fitToCanvas(cropCell(sheet, i * cell, 0, cell, sheet.height), 128, 128, 2));
  } else {
    for (let i = 0; i < 6; i++) frames.push(body);
  }
  // pose order: idle, ready, attack, hurt, victory, ko
  const slots = frames.map((im, i) => ({ im, x: (i % 3) * 130, y: Math.floor(i / 3) * 130 }));
  const atlas = blank(512, 256);
  for (const s of slots) blit(atlas, s.im, s.x, s.y);

  const foot = 2 + nudgeY;
  const part = (i: number, dx = 0, dy = 0) => {
    const s = slots[i];
    const x = Math.round(-8 - s.im.width / 2 + dx);
    const y = Math.round(foot - s.im.height + dy);
    return [x, y, 0, 0, 100, 0, s.x, s.y, s.im.width, s.im.height, 0].join(",");
  };
  const frameRow = (i: number, dx = 0, dy = 0) => "0,1," + part(i, dx, dy) + ",";
  const cggFrames = [
    frameRow(0),
    frameRow(0, 0, -1),
    frameRow(1),
    frameRow(2),
    frameRow(3),
    frameRow(4),
    frameRow(5),
  ];
  const cgg = cggFrames.join("\n") + "\n";
  const timeline: Record<string, string> = {
    idle: "0,0,0,12,\n1,0,0,12,\n",
    standby: "2,0,0,8,\n",
    atk: "3,0,0,6,\n3,-4,0,6,\n0,0,0,6,\n",
    move: "0,-2,0,6,\n1,2,0,6,\n",
    jump: "2,0,-6,6,\n0,0,0,6,\n",
    magic_standby: "2,0,0,8,\n",
    magic_atk: "2,0,0,6,\n3,0,0,8,\n0,0,0,6,\n",
    limit_atk: "3,0,0,6,\n2,0,0,6,\n3,0,0,8,\n0,0,0,6,\n",
    dying: "4,0,0,16,\n",
    dead: "6,0,0,40,\n",
    win_before: "5,0,0,8,\n0,0,0,6,\n",
    win: "5,0,0,10,\n5,0,-2,10,\n",
  };
  const atlasPng = encodePng(atlas);
  const icon = makeIcon(body);
  const ills = makeIlls(body);
  const files: Record<string, Uint8Array | string> = {};
  const put = (name: string, data: Uint8Array | string) => { files["vision-pack/art/unit/" + name] = data; };
  put("unit_anime_" + unitId + ".png", atlasPng);
  put("unit_anime_" + unitId + "_OD.png", atlasPng);
  put("unit_cgg_" + unitId + ".csv", cgg);
  put("unit_cgg_" + unitId + "_OD.csv", cgg);
  for (const anim of ANIMS) {
    const text = timeline[anim].replace(/\\n/g, "\n");
    put("unit_" + anim + "_cgs_" + unitId + ".csv", text);
  }
  put("unit_overdrive_cgs_" + unitId + "_OD.csv", timeline.limit_atk.replace(/\\n/g, "\n"));
  put("unit_overdrive_before_cgs_" + unitId + ".csv", "2,0,0,8,\n");
  put("unit_icon_" + unitId + ".png", encodePng(icon));
  put("unit_ills_" + unitId + ".png", encodePng(ills));
  return { files, icon, ills };
}

export function maybeFlip(img: RgbaImage, flip: boolean): RgbaImage {
  return flip ? flipHorizontal(img) : img;
}
