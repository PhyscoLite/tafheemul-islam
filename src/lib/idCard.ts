import emblemUrl from "../assets/trust-emblem.webp";

// Standard ID card (CR80) held upright, the size PVC card printers and lanyard sleeves expect.
const CARD_MM = { width: 54, height: 85.6 };

// Everything below is drawn in tenths of a millimetre.
const W = 540;
const H = 856;
export const CARD_RATIO = `${W} / ${H}`;

const PREVIEW_SCALE = 1.5;
const PRINT_SCALE = 2.5; // 635 dpi

const DEEP = "#0a301d";
const FIELD = "#12372a";
const LIME = "#bcff5f";
const LEAF = "#17a27c";
const SUN = "#ffb83f";
const MUTED = "#587064";
const PLACEHOLDER = "#a9b8b0";

const DISPLAY = `"Sora", "Noto Nastaliq Urdu", "Nirmala UI", sans-serif`;
const BODY = `"Inter", "Noto Nastaliq Urdu", "Nirmala UI", sans-serif`;

export type IdCardContent = {
  cardNo: number | null;
  name: string;
  age: string;
  address: string;
  /** YYYY-MM-DD, or null while the card is still a draft. */
  issuedOn: string | null;
  photo: CanvasImageSource | null;
};

export type CardSide = "front" | "back";

export const formatCardNo = (n: number | null) => (n === null ? "TIT-····" : `TIT-${String(n).padStart(4, "0")}`);

export const formatIssueDate = (iso: string | null) =>
  (iso ? new Date(`${iso}T00:00:00`) : new Date()).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

let emblem: Promise<HTMLImageElement> | null = null;
function loadEmblem() {
  emblem ??= new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      emblem = null;
      reject(new Error("Could not load the trust logo."));
    };
    img.src = emblemUrl;
  });
  return emblem;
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

function drawFront(ctx: Ctx, card: IdCardContent, logo: HTMLImageElement) {
  const cx = W / 2;

  // Green field with a curved lower edge that the photo sits across.
  const field = new Path2D();
  field.moveTo(0, 0);
  field.lineTo(W, 0);
  field.lineTo(W, 330);
  field.quadraticCurveTo(cx, 470, 0, 330);
  field.closePath();
  ctx.fillStyle = FIELD;
  ctx.fill(field);

  // The two leaves of the trust's emblem, opening out from behind the photo.
  ctx.save();
  ctx.clip(field);
  ctx.fillStyle = "rgba(23, 162, 124, 0.30)";
  leaf(ctx, cx, 460, 400, 88, -Math.PI * 0.83);
  leaf(ctx, cx, 460, 400, 88, -Math.PI * 0.17);
  ctx.restore();

  ctx.drawImage(logo, 38, 36, 84, 84);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 37px ${DISPLAY}`;
  ctx.fillText("Tafheem-ul-Islam", 140, 76);
  ctx.fillStyle = LIME;
  ctx.font = `600 27px ${DISPLAY}`;
  ctx.fillText("Trust", 140, 111);

  // Photo, ringed like the emblem: sun arc above, leaf green below.
  const py = 330;
  const r = 143;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(cx, py, r + 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, py, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "#e4eee8";
  ctx.fillRect(cx - r, py - r, r * 2, r * 2);
  if (card.photo) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(card.photo, cx - r, py - r, r * 2, r * 2);
  } else {
    ctx.fillStyle = "#c3d5cb";
    ctx.beginPath();
    ctx.arc(cx, py - 28, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx, py + 130, 98, 92, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.lineWidth = 11;
  const deg = Math.PI / 180;
  ctx.strokeStyle = SUN;
  ctx.beginPath();
  ctx.arc(cx, py, r + 13, 207 * deg, 333 * deg);
  ctx.stroke();
  ctx.strokeStyle = LEAF;
  ctx.beginPath();
  ctx.arc(cx, py, r + 13, 339 * deg, 201 * deg);
  ctx.stroke();

  // Name: one line if it fits at a good size, otherwise two.
  ctx.textAlign = "center";
  ctx.fillStyle = card.name.trim() ? DEEP : PLACEHOLDER;
  const text = card.name.trim() || "Full name";
  const font = (px: number) => `700 ${px}px ${DISPLAY}`;
  let name = fit(ctx, text, font, 44, 34, W - 72, 1);
  ctx.font = font(34);
  if (wrap(ctx, text, W - 72).length > 1) name = fit(ctx, text, font, 36, 24, W - 72, 2);
  ctx.font = font(name.size);
  const twoLines = name.lines.length > 1;
  const nameY = twoLines ? 553 : 572;
  name.lines.forEach((l, i) => ctx.fillText(l, cx, nameY + i * name.size * 1.16));

  ctx.font = `600 25px ${BODY}`;
  const role = "Partner";
  const pillW = ctx.measureText(role).width + 52;
  const pillY = twoLines ? 612 : 600;
  ctx.fillStyle = LIME;
  ctx.beginPath();
  ctx.roundRect(cx - pillW / 2, pillY, pillW, 44, 22);
  ctx.fill();
  ctx.fillStyle = DEEP;
  ctx.fillText(role, cx, pillY + 31);

  const column = (x: number, label: string, value: string, empty: boolean) => {
    ctx.fillStyle = MUTED;
    ctx.font = `400 22px ${BODY}`;
    ctx.fillText(label, x, 712);
    ctx.fillStyle = empty ? PLACEHOLDER : DEEP;
    ctx.font = `600 32px ${DISPLAY}`;
    ctx.fillText(value, x, 752);
  };
  column(162, "ID number", formatCardNo(card.cardNo), card.cardNo === null);
  column(378, "Age", `${card.age || "00"} years`, !card.age);
  ctx.fillStyle = "#d3dfd8";
  ctx.fillRect(cx - 1, 692, 2, 64);

  ctx.fillStyle = FIELD;
  ctx.fillRect(0, 794, W, H - 794);
  ctx.fillStyle = SUN;
  ctx.fillRect(0, 788, W, 6);
  ctx.fillStyle = "#ffffff";
  ctx.font = `600 24px ${BODY}`;
  ctx.fillText("tafheemul-islam.com", cx, 834);
}

function drawBack(ctx: Ctx, card: IdCardContent, logo: HTMLImageElement) {
  const x = 46;
  const width = W - x * 2;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = SUN;
  ctx.fillRect(0, 0, W, 10);

  const label = (t: string, y: number) => {
    ctx.fillStyle = MUTED;
    ctx.font = `400 22px ${BODY}`;
    ctx.fillText(t, x, y);
  };

  label("Address", 76);
  const address = card.address.trim();
  ctx.fillStyle = address ? DEEP : PLACEHOLDER;
  const font = (px: number) => `600 ${px}px ${BODY}`;
  const fitted = fit(ctx, address || "House, village, district, PIN code", font, 31, 21, width, 5);
  ctx.font = font(fitted.size);
  fitted.lines.forEach((l, i) => ctx.fillText(l, x, 120 + i * fitted.size * 1.34));

  label("Issued on", 348);
  ctx.fillStyle = DEEP;
  ctx.font = `600 29px ${BODY}`;
  ctx.fillText(formatIssueDate(card.issuedOn), x, 386);

  // Left blank on purpose: signed or stamped by hand after printing.
  ctx.fillStyle = "#9db0a5";
  ctx.fillRect(284, 458, W - x - 284, 2);
  ctx.fillStyle = MUTED;
  ctx.textAlign = "center";
  ctx.font = `400 21px ${BODY}`;
  ctx.fillText("Authorised signatory", (284 + W - x) / 2, 488);

  const field = new Path2D();
  field.moveTo(0, 580);
  field.quadraticCurveTo(W / 2, 480, W, 580);
  field.lineTo(W, H);
  field.lineTo(0, H);
  field.closePath();
  ctx.fillStyle = FIELD;
  ctx.fill(field);
  ctx.save();
  ctx.clip(field);
  ctx.fillStyle = "rgba(23, 162, 124, 0.13)";
  leaf(ctx, W / 2, 900, 400, 88, -Math.PI * 0.83);
  leaf(ctx, W / 2, 900, 400, 88, -Math.PI * 0.17);
  ctx.restore();

  ctx.drawImage(logo, W / 2 - 42, 492 + 14, 84, 84);
  ctx.fillStyle = LIME;
  ctx.font = `600 23px ${BODY}`;
  ctx.fillText("If found, please return to", W / 2, 640);
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 32px ${DISPLAY}`;
  ctx.fillText("Tafheem-ul-Islam Trust", W / 2, 684);
  ctx.font = `400 22px ${BODY}`;
  ctx.fillText("Anantnag district, Jammu and Kashmir", W / 2, 722);
  ctx.font = `600 25px ${BODY}`;
  ctx.fillText("+91 99068 22744", W / 2, 774);
  ctx.font = `400 22px ${BODY}`;
  ctx.fillText("tafeemulislam524@gmail.com", W / 2, 808);
}

/** Draws one side of the card. The on-screen preview and the PDF both come from here, so they always match. */
export async function renderIdCard(side: CardSide, card: IdCardContent, scale = PREVIEW_SCALE) {
  const [logo] = await Promise.all([loadEmblem(), loadFonts(card.name + card.address)]);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  (side === "front" ? drawFront : drawBack)(ctx, card, logo);
  return canvas;
}

/** Two card-sized pages: front, then back. */
export async function createIdCardPdf(card: IdCardContent) {
  const [{ jsPDF }, front, back] = await Promise.all([
    import("jspdf"),
    renderIdCard("front", card, PRINT_SCALE),
    renderIdCard("back", card, PRINT_SCALE),
  ]);
  const size: [number, number] = [CARD_MM.width, CARD_MM.height];
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: size });
  pdf.setProperties({ title: `ID card ${formatCardNo(card.cardNo)}`, author: "Tafheem-ul-Islam Trust" });
  pdf.addImage(front.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, ...size);
  pdf.addPage(size, "portrait");
  pdf.addImage(back.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, ...size);
  return pdf;
}

export async function downloadIdCard(card: IdCardContent) {
  const pdf = await createIdCardPdf(card);
  const name = card.name.trim().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-");
  pdf.save(`${formatCardNo(card.cardNo)}-${name}.pdf`);
}
