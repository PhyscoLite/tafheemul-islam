import founderUrl from "../assets/founder.webp";
import { BANK_ACCOUNTS, DONATION_QR } from "./donation";
import { loadSignature } from "./signature";

// 4 x 3 inch badge on its side, a common lanyard holder size. The bank details and a QR code large
// enough to scan do not fit on a bank-card-sized (CR80) card.
const CARD_MM = { width: 101.6, height: 76.2 };

// Everything below is drawn on this grid, about 0.12 mm to a unit.
const W = 856;
const H = 642;
export const CARD_RATIO = `${W} / ${H}`;

const PREVIEW_SCALE = 2;
const PRINT_SCALE = 3; // 642 dpi

const DEEP = "#0a301d";
const FIELD = "#12372a";
const LIME = "#bcff5f";
const LEAF = "#17a27c";
const SUN = "#ffb83f";
const MUTED = "#587064";
const PLACEHOLDER = "#a9b8b0";

const DISPLAY = `"Sora", "Noto Nastaliq Urdu", "Nirmala UI", sans-serif`;
const BODY = `"Inter", "Noto Nastaliq Urdu", "Nirmala UI", sans-serif`;

export type CardPhoto = HTMLCanvasElement | ImageBitmap;

export type IdCardContent = {
  /** Null while the card is still a draft. */
  cardNo: number | null;
  name: string;
  address: string;
  phone: string;
  photo: CardPhoto | null;
};

export const formatCardNo = (n: number | null) => (n === null ? "TIT-····" : `TIT-${String(n).padStart(4, "0")}`);

export const formatIssueDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load a picture for the card. Please try again."));
    img.src = src;
  });
}

type Pictures = Record<"founder" | "signature" | "stamp", HTMLImageElement>;

let pictures: Promise<Pictures> | null = null;
/** The pictures every card carries. */
function loadPictures() {
  pictures ??= (async () => {
    const urls = await loadSignature();
    const [founder, signature, stamp] = await Promise.all([founderUrl, urls.signature, urls.stamp].map(loadImage));
    return { founder, signature, stamp };
  })().catch((e) => {
    pictures = null;
    throw e;
  });
  return pictures;
}

// Canvas text silently falls back to a system font unless the web font is already loaded.
async function loadFonts(text: string) {
  const faces = [`700 40px "Sora"`, `600 40px "Sora"`, `600 24px "Inter"`, `400 24px "Inter"`];
  await Promise.all(faces.map((f) => document.fonts.load(f, `Aa ${text}`))).catch(() => {});
}

type Ctx = CanvasRenderingContext2D;

function wrap(ctx: Ctx, text: string, maxWidth: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/)) {
    const joined = line ? `${line} ${word}` : word;
    if (ctx.measureText(joined).width <= maxWidth) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    // A single word wider than the card has to be split.
    for (const ch of word) {
      if (line && ctx.measureText(line + ch).width > maxWidth) {
        lines.push(line);
        line = "";
      }
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Largest size, from `max` down to `min`, at which the text fits in `maxLines`. */
function fit(ctx: Ctx, text: string, font: (px: number) => string, max: number, min: number, width: number, maxLines: number) {
  for (let size = max; ; size -= 1) {
    ctx.font = font(size);
    const lines = wrap(ctx, text, width);
    if (lines.length <= maxLines || size <= min) return { size, lines: lines.slice(0, maxLines) };
  }
}

function leaf(ctx: Ctx, x: number, y: number, length: number, width: number, angle: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(length * 0.25, -width, length * 0.75, -width, length, 0);
  ctx.bezierCurveTo(length * 0.75, width, length * 0.25, width, 0, 0);
  ctx.fill();
  ctx.restore();
}

/** Ring in the emblem's colours: sun arc above, leaf green below. */
function ring(ctx: Ctx, cx: number, cy: number, r: number) {
  const deg = Math.PI / 180;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(cx, cy, r + 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = SUN;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 8, 205 * deg, 335 * deg);
  ctx.stroke();
  ctx.strokeStyle = LEAF;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 8, 340 * deg, 200 * deg);
  ctx.stroke();
}

function drawHeader(ctx: Ctx) {
  const field = new Path2D();
  field.moveTo(0, 0);
  field.lineTo(W, 0);
  field.lineTo(W, 114);
  field.quadraticCurveTo(400, 114, 0, 232);
  field.closePath();
  ctx.fillStyle = FIELD;
  ctx.fill(field);

  // The two leaves of the trust's emblem, opening out from behind the founder.
  ctx.save();
  ctx.clip(field);
  ctx.fillStyle = "rgba(23, 162, 124, 0.17)";
  leaf(ctx, 152, 150, 430, 84, -Math.PI * 0.12);
  leaf(ctx, 152, 150, 430, 84, -Math.PI * 0.88);
  ctx.restore();

  const x = 302;
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  const title = "TAFHEMULISLAM TRUST";
  const { size } = fit(ctx, title, (px) => `700 ${px}px ${DISPLAY}`, 46, 30, W - x - 30, 1);
  ctx.font = `700 ${size}px ${DISPLAY}`;
  ctx.fillText(title, x, 62);

  const pair = (at: number, label: string, value: string) => {
    ctx.fillStyle = "#cfe0d6";
    ctx.font = `400 21px ${BODY}`;
    ctx.fillText(label, at, 97);
    const valueX = at + ctx.measureText(label).width + 8;
    ctx.fillStyle = LIME;
    ctx.font = `600 22px ${BODY}`;
    ctx.fillText(value, valueX, 97);
    return valueX + ctx.measureText(value).width;
  };
  const end = pair(x, "Reg. ID", "JK/2024/0418883");
  pair(end + 28, "PAN", "AAETT9218R");
}

function drawFounder(ctx: Ctx, founder: HTMLImageElement) {
  const cx = 152;
  const cy = 148;
  const r = 112;
  ring(ctx, cx, cy, r);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(founder, cx - r, cy - r, r * 2, r * 2);
  ctx.restore();

  ctx.textAlign = "center";
  ctx.font = `600 21px ${DISPLAY}`;
  const caption = "Mia Basheer Sb. Larvi";
  const w = ctx.measureText(caption).width + 36;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.roundRect(cx - w / 2 - 5, 245, w + 10, 50, 25);
  ctx.fill();
  ctx.fillStyle = FIELD;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, 250, w, 40, 20);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.fillText(caption, cx, 277);
}

// The holder's photo and the signature share this centre line.
const RIGHT = 700;

function drawPhoto(ctx: Ctx, photo: CardPhoto | null) {
  const cy = 225;
  const r = 98;
  ring(ctx, RIGHT, cy, r);
  ctx.save();
  ctx.beginPath();
  ctx.arc(RIGHT, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "#e4eee8";
  ctx.fillRect(RIGHT - r, cy - r, r * 2, r * 2);
  if (photo) {
    // Photos are saved square. A few were saved taller than wide: those lose more at the bottom than the top.
    const side = Math.min(photo.width, photo.height);
    const left = (photo.width - side) / 2;
    const top = (photo.height - side) * 0.3;
    ctx.drawImage(photo, left, top, side, side, RIGHT - r, cy - r, r * 2, r * 2);
  } else {
    ctx.fillStyle = "#bccfc4";
    ctx.beginPath();
    ctx.ellipse(RIGHT, cy - 21, 36, 41, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(RIGHT, cy + 100, 75, 68, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawSignature(ctx: Ctx, signature: HTMLImageElement, stamp: HTMLImageElement) {
  const place = (img: HTMLImageElement, top: number, w: number) =>
    ctx.drawImage(img, RIGHT - w / 2, top, w, (w * img.height) / img.width);
  place(signature, 342, 106);
  place(stamp, 403, 160);

  ctx.textAlign = "center";
  ctx.fillStyle = DEEP;
  ctx.font = `600 21px ${DISPLAY}`;
  ctx.fillText("Peerzada Mohd Hussain", RIGHT, 464);
  ctx.font = `600 21px ${BODY}`;
  ctx.fillText("9906822744", RIGHT, 488);
}

function drawDetails(ctx: Ctx, card: IdCardContent) {
  const labelX = 36;
  const valueX = 190;
  const width = 370;
  const top = 316;
  const height = 166;
  const gap = 14;
  const font = (px: number) => `600 ${px}px ${BODY}`;

  const rows = [
    { label: "Name", value: card.name.trim(), sample: "Full name" },
    { label: "Residence", value: card.address.trim(), sample: "House, village, district, PIN code" },
    { label: "Contact No.", value: card.phone.trim(), sample: "00000 00000" },
  ].filter((r) => r.value || card.cardNo === null); // Samples are for drafts only, never for print.

  // One size for all three, stepping down until even a long address fits.
  let size = 26;
  let texts: string[][];
  let used: number;
  for (; ; size -= 1) {
    ctx.font = font(size);
    texts = rows.map((r) => wrap(ctx, r.value || r.sample, width));
    used = texts.flat().length * size * 1.24 + gap * (rows.length - 1);
    if (used <= height || size === 16) break;
  }

  ctx.textAlign = "left";
  let y = top + (height - used) / 2 + size * 0.95;
  rows.forEach((row, i) => {
    ctx.fillStyle = MUTED;
    ctx.font = `400 ${Math.min(size, 23)}px ${BODY}`;
    ctx.fillText(row.label, labelX, y);
    ctx.fillText(":", valueX - 16, y);
    ctx.fillStyle = row.value ? DEEP : PLACEHOLDER;
    ctx.font = font(size);
    for (const line of texts[i]) {
      ctx.fillText(line, valueX, y);
      y += size * 1.24;
    }
    y += gap;
  });
}

/** `box` is the white square around the code, including the empty margin of 3 squares that scanners need. */
function drawQr(ctx: Ctx, x: number, y: number, box: number) {
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.roundRect(x, y, box, box, 10);
  ctx.fill();

  // Whole pixels only, so that every square has a hard edge.
  const scale = ctx.getTransform().a;
  const count = DONATION_QR.length;
  const px = Math.floor((box * scale) / (count + 6));
  const inset = (box * scale - px * count) / 2;
  const left = Math.round(x * scale + inset);
  const top = Math.round(y * scale + inset);
  ctx.save();
  ctx.resetTransform();
  ctx.fillStyle = "#000000";
  DONATION_QR.forEach((row, r) =>
    row.forEach((dark, c) => {
      if (dark) ctx.fillRect(left + c * px, top + r * px, px, px);
    }),
  );
  ctx.restore();
}

function drawFooter(ctx: Ctx) {
  const top = 504;
  const left = 36;
  const right = 666;
  ctx.fillStyle = FIELD;
  ctx.fillRect(0, top, W, H - top);
  ctx.fillStyle = SUN;
  ctx.fillRect(0, top - 4, W, 4);

  ctx.textAlign = "left";
  BANK_ACCOUNTS.forEach(({ short, account, ifsc }, i) => {
    const x = i === 0 ? left : 356;
    ctx.fillStyle = LIME;
    ctx.font = `600 19px ${DISPLAY}`;
    ctx.fillText(short, x, 533);
    const line = (label: string, value: string, y: number, size: number) => {
      ctx.fillStyle = "#cfe0d6";
      ctx.font = `400 18px ${BODY}`;
      ctx.fillText(label, x, y);
      ctx.fillStyle = "#ffffff";
      ctx.font = `600 ${size}px ${BODY}`;
      ctx.fillText(value, x + 50, y);
    };
    line("A/c", account, 562, 25);
    line("IFSC", ifsc, 588, 21);
  });

  ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
  ctx.fillRect(334, 518, 1.5, 70);
  ctx.fillRect(left, 602, right - left, 1.5);

  ctx.fillStyle = "#ffffff";
  ctx.font = `600 20px ${BODY}`;
  ctx.fillText("tafeemulislam524@gmail.com", left, 627);
  ctx.textAlign = "right";
  ctx.fillStyle = LIME;
  ctx.fillText("Scan to donate by UPI", right, 627);

  drawQr(ctx, 690, 508, 130);
}

/** Draws the card. The on-screen preview and the PDF both come from here, so they always match. */
export async function renderIdCard(card: IdCardContent, scale = PREVIEW_SCALE) {
  const [{ founder, signature, stamp }] = await Promise.all([loadPictures(), loadFonts(card.name + card.address)]);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.imageSmoothingQuality = "high";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  drawHeader(ctx);
  drawFounder(ctx, founder);
  drawPhoto(ctx, card.photo);
  drawDetails(ctx, card);
  drawSignature(ctx, signature, stamp);
  drawFooter(ctx);
  return canvas;
}

/** One card-sized page. */
export async function createIdCardPdf(card: IdCardContent) {
  const [{ jsPDF }, face] = await Promise.all([import("jspdf"), renderIdCard(card, PRINT_SCALE)]);
  const size: [number, number] = [CARD_MM.width, CARD_MM.height];
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: size });
  pdf.setProperties({ title: `ID card ${formatCardNo(card.cardNo)}`, author: "Tafheem-ul-Islam Trust" });
  pdf.addImage(face.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, ...size);
  return pdf;
}

export async function downloadIdCard(card: IdCardContent) {
  const pdf = await createIdCardPdf(card);
  const name = card.name.trim().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-");
  pdf.save(`${formatCardNo(card.cardNo)}-${name}.pdf`);
}
