import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, PointerEvent } from "react";
import { Download, IdCard as IdCardIcon, Loader2, Save, Trash2, Upload } from "lucide-react";
import { supabase, type IdCard, GALLERY_SCHEMA, ID_CARDS_TABLE } from "../lib/supabase";
import { deleteMedia, privatePhotoLinks, uploadMedia } from "../lib/media";
import {
  CARD_RATIO,
  PHOTO_RATIO,
  downloadIdCard,
  formatCardNo,
  formatIssueDate,
  renderIdCard,
  type IdCardContent,
} from "../lib/idCard";

// Same limits as the checks in supabase/migrations.
const MAX_NAME = 60;
const MAX_ADDRESS = 160;
const PHONE_PATTERN = "[+]?[0-9 \\-]{10,17}";
const PHOTO_PX = { width: Math.round(720 * PHOTO_RATIO), height: 720 };

type ShowToast = (msg: string, type: "success" | "error") => void;
type Crop = { zoom: number; x: number; y: number };

// Slightly above centre, where the face usually is.
const START_CROP: Crop = { zoom: 1, x: 0.5, y: 0.4 };

/** Part of the source photo that `crop` selects, and the crop centre after keeping it inside the photo. */
function cropArea(photo: ImageBitmap, crop: Crop) {
  const height = Math.min(photo.height, photo.width / PHOTO_RATIO) / crop.zoom;
  const width = height * PHOTO_RATIO;
  const clamp = (v: number, size: number, part: number) => Math.min(Math.max(v * size, part / 2), size - part / 2);
  const cx = clamp(crop.x, photo.width, width);
  const cy = clamp(crop.y, photo.height, height);
  return { left: cx - width / 2, top: cy - height / 2, width, height, x: cx / photo.width, y: cy / photo.height };
}

function cropPhoto(photo: ImageBitmap, crop: Crop) {
  const { left, top, width, height } = cropArea(photo, crop);
  const canvas = document.createElement("canvas");
  canvas.width = PHOTO_PX.width;
  canvas.height = PHOTO_PX.height;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  // JPEG has no transparency; see-through PNGs would otherwise turn black.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(photo, left, top, width, height, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function loadSavedCard(card: IdCard): Promise<IdCardContent> {
  const link = (await privatePhotoLinks([card.photo_path]))[card.photo_path];
  const res = link ? await fetch(link).catch(() => null) : null;
  if (!res?.ok) throw new Error("Could not load the photo for this card.");
  return {
    cardNo: card.card_no,
    name: card.name,
    address: card.address,
    phone: card.phone ?? "",
    photo: await createImageBitmap(await res.blob()),
  };
}

// Supabase database errors are plain objects with a message, not Error instances.
const errorText = (e: unknown) =>
  (e as { message?: string } | null)?.message || "Something went wrong. Please try again.";

function CardFace({ card }: { card: IdCardContent }) {
  const [src, setSrc] = useState<HTMLCanvasElement | null>(null);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let stale = false;
    renderIdCard(card)
      .then((c) => {
        if (stale) return;
        setSrc(c);
        setFailed(false);
      })
      .catch((e) => {
        console.error("ID card preview failed:", e);
        if (!stale) setFailed(true);
      });
    return () => {
      stale = true;
    };
  }, [card]);

  useEffect(() => {
    if (!src || !ref.current) return;
    ref.current.width = src.width;
    ref.current.height = src.height;
    ref.current.getContext("2d")!.drawImage(src, 0, 0);
  }, [src]);

  if (failed) {
    return <p className="text-sm text-red-700">The card could not be drawn. Please check your connection and reload the page.</p>;
  }
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={`ID card${card.name ? ` of ${card.name}` : ""}`}
      style={{ aspectRatio: CARD_RATIO }}
      className="w-full max-w-[560px] rounded-xl sm:rounded-2xl bg-white shadow-lg shadow-[#0a301d]/15"
    />
  );
}

export function IdCardsTab({ showToast }: { showToast: ShowToast }) {
  const [cards, setCards] = useState<IdCard[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [loadingCards, setLoadingCards] = useState(true);

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [photo, setPhoto] = useState<ImageBitmap | null>(null);
  const [crop, setCrop] = useState<Crop>(START_CROP);
  const [dragOver, setDragOver] = useState(false);
  const [saving, setSaving] = useState(false);

  // The saved card on show, or null while a new one is being filled in.
  const [saved, setSaved] = useState<{ id: string; content: IdCardContent } | null>(null);
  const [draft, setDraft] = useState<IdCardContent>({ cardNo: null, name: "", address: "", phone: "", photo: null });
  const [busyId, setBusyId] = useState<string | null>(null);

  const fileInput = useRef<HTMLInputElement>(null);
  const previewBox = useRef<HTMLDivElement>(null);
  const drag = useRef<{ px: number; py: number; from: Crop } | null>(null);

  const loadCards = useCallback(async () => {
    setLoadingCards(true);
    const { data, error } = await supabase
      .schema(GALLERY_SCHEMA)
      .from(ID_CARDS_TABLE)
      .select("*")
      .eq("is_archived", false)
      .order("card_no", { ascending: false });
    if (error) {
      showToast(error.message, "error");
    } else {
      setCards(data || []);
      privatePhotoLinks((data || []).map((c) => c.photo_path))
        .then(setThumbs)
        .catch((err) => showToast(errorText(err), "error"));
    }
    setLoadingCards(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadCards();
  }, [loadCards]);

  useEffect(() => {
    setDraft({ cardNo: null, name, address, phone, photo: photo && cropPhoto(photo, crop) });
  }, [name, address, phone, photo, crop]);

  const choosePhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (!file.type.startsWith("image/")) throw new Error();
      setPhoto(await createImageBitmap(file, { imageOrientation: "from-image" }));
      setCrop(START_CROP);
      setSaved(null);
    } catch {
      showToast("This photo could not be opened. Please choose a JPG or PNG photo.", "error");
    }
  };

  const moveCrop = (from: Crop, dx: number, dy: number) => {
    if (!photo) return;
    const { width, height } = cropArea(photo, from);
    const next = { ...from, x: from.x + (dx * width) / photo.width, y: from.y + (dy * height) / photo.height };
    const { x, y } = cropArea(photo, next);
    setCrop({ ...next, x, y });
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!photo) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = cropArea(photo, crop);
    drag.current = { px: e.clientX, py: e.clientY, from: { ...crop, x, y } };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const { clientWidth, clientHeight } = e.currentTarget;
    moveCrop(drag.current.from, (drag.current.px - e.clientX) / clientWidth, (drag.current.py - e.clientY) / clientHeight);
  };
  const onCropKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    moveCrop(crop, step[0] * 0.03, step[1] * 0.03);
  };

  // On a phone the preview sits below the form and above the list, so bring it on screen.
  const showPreview = () => {
    const box = previewBox.current;
    if (!box) return;
    const { top, bottom } = box.getBoundingClientRect();
    if (top < 80 || bottom > window.innerHeight) box.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!photo) return showToast("Please add a photo.", "error");
    if (!name.trim() || !address.trim()) return showToast("Please fill in the name and residence.", "error");

    setSaving(true);
    let uploaded: string | null = null;
    try {
      const cropped = cropPhoto(photo, crop);
      const blob = await new Promise<Blob | null>((resolve) => cropped.toBlob(resolve, "image/jpeg", 0.9));
      if (!blob) throw new Error("The photo could not be prepared. Please try another one.");

      uploaded = await uploadMedia(blob, "id-card");

      const { data, error } = await supabase
        .schema(GALLERY_SCHEMA)
        .from(ID_CARDS_TABLE)
        .insert({ name: name.trim(), address: address.trim(), phone: phone.trim(), photo_path: uploaded })
        .select()
        .single<IdCard>();
      if (error) throw error;
      uploaded = null;

      setSaved({
        id: data.id,
        content: {
          cardNo: data.card_no,
          name: data.name,
          address: data.address,
          phone: data.phone ?? "",
          photo: cropped,
        },
      });
      setName("");
      setAddress("");
      setPhone("");
      setPhoto(null);
      showToast(`ID card ${formatCardNo(data.card_no)} saved.`, "success");
      showPreview();
      loadCards();
    } catch (err) {
      if (uploaded) await deleteMedia(uploaded).catch(() => {});
      showToast(errorText(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const withCard = async (card: IdCard, action: (content: IdCardContent) => Promise<void> | void) => {
    setBusyId(card.id);
    try {
      await action(saved?.id === card.id ? saved.content : await loadSavedCard(card));
    } catch (err) {
      showToast(errorText(err), "error");
    } finally {
      setBusyId(null);
    }
  };

  const openCard = (card: IdCard) =>
    withCard(card, (content) => {
      setSaved({ id: card.id, content });
      showPreview();
    });

  // Cards made before the contact number was on the design.
  const addPhone = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!saved) return;
    const value = String(new FormData(e.currentTarget).get("phone")).trim();
    setBusyId(saved.id);
    const { data, error } = await supabase
      .schema(GALLERY_SCHEMA)
      .from(ID_CARDS_TABLE)
      .update({ phone: value })
      .eq("id", saved.id)
      .select("id");
    setBusyId(null);
    if (error || !data?.length) {
      showToast(error?.message || "Could not add the number. Please sign in again.", "error");
      return;
    }
    setSaved({ id: saved.id, content: { ...saved.content, phone: value } });
    showToast("Contact number added.", "success");
    loadCards();
  };

  const removeCard = async (card: IdCard) => {
    if (!window.confirm(`Remove the ID card of "${card.name}" (${formatCardNo(card.card_no)}) from this list?`)) return;
    const { data, error } = await supabase
      .schema(GALLERY_SCHEMA)
      .from(ID_CARDS_TABLE)
      .update({ is_archived: true })
      .eq("id", card.id)
      .select("id");
    if (error || !data?.length) {
      showToast(error?.message || "Could not remove this card. Please sign in again.", "error");
      return;
    }
    if (saved?.id === card.id) setSaved(null);
    showToast("ID card removed.", "success");
    loadCards();
  };

  const shown = saved?.content ?? draft;
  const inputClass =
    "w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-[#12372a] text-sm outline-none bg-white";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-8 items-start">
      <div className="lg:col-span-2 bg-white border border-gray-200 rounded-2xl p-6 md:p-8 shadow-sm flex flex-col gap-6">
        <div>
          <h2 className="font-display text-xl font-bold text-gray-900">New ID Card</h2>
          <p className="text-sm text-gray-500 mt-1">Fill in the four details. The card builds itself as you type.</p>
        </div>

        <form onSubmit={handleSave} onChange={() => setSaved(null)} className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-gray-700">Photo</span>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              className="hidden"
              aria-label="Photo"
              onChange={(e) => {
                choosePhoto(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            {photo ? (
              <div className="flex items-center gap-4 rounded-2xl border border-gray-200 bg-gray-50 p-4">
                <div
                  tabIndex={0}
                  role="group"
                  aria-label="Photo position. Drag, or use the arrow keys."
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={() => (drag.current = null)}
                  onPointerCancel={() => (drag.current = null)}
                  onKeyDown={onCropKey}
                  style={{ aspectRatio: PHOTO_RATIO }}
                  className="w-28 shrink-0 rounded-xl overflow-hidden cursor-grab active:cursor-grabbing touch-none ring-4 ring-white shadow focus-visible:ring-[#bcff5f] outline-none"
                >
                  <CropView photo={draft.photo} />
                </div>
                <div className="flex-1 min-w-0 flex flex-col gap-3">
                  <p className="text-xs text-gray-500">Drag to centre the face.</p>
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-gray-700">
                    Zoom
                    <input
                      type="range"
                      min={1}
                      max={4}
                      step={0.05}
                      value={crop.zoom}
                      onChange={(e) => {
                        const zoom = Number(e.target.value);
                        const { x, y } = cropArea(photo, crop);
                        setCrop({ zoom, x, y });
                      }}
                      className="w-full accent-[#12372a]"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => fileInput.current?.click()}
                    className="self-start whitespace-nowrap text-xs font-semibold text-[#12372a] underline underline-offset-4 hover:opacity-70"
                  >
                    Change photo
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  choosePhoto(e.dataTransfer.files?.[0]);
                }}
                className={`border-2 border-dashed rounded-2xl p-8 flex flex-col items-center gap-3 transition-colors ${
                  dragOver ? "border-[#12372a] bg-[#e8fccd]/40" : "border-gray-200 hover:border-gray-300 bg-gray-50"
                }`}
              >
                <span className="w-12 h-12 rounded-xl bg-[#e8fccd] flex items-center justify-center">
                  <Upload size={22} className="text-[#12372a]" />
                </span>
                <span className="text-sm font-semibold text-gray-700">Drop photo or click to browse</span>
              </button>
            )}
          </div>

          <label className="flex flex-col gap-1.5 text-sm font-semibold text-gray-700">
            Name
            <input
              type="text"
              required
              maxLength={MAX_NAME}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name"
              className={`${inputClass} font-normal`}
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-semibold text-gray-700">
            Residence
            <textarea
              required
              maxLength={MAX_ADDRESS}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="House, village, district, PIN code"
              className={`${inputClass} font-normal resize-none h-24`}
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-semibold text-gray-700">
            Contact number
            <input
              type="tel"
              required
              pattern={PHONE_PATTERN}
              title="At least 10 digits"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 99068XXXXX"
              className={`${inputClass} font-normal`}
            />
          </label>

          <button
            type="submit"
            disabled={saving}
            className="bg-[#12372a] text-white py-3.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            {saving ? "Saving..." : "Save ID Card"}
          </button>
        </form>
      </div>

      <div className="lg:col-span-3 flex flex-col gap-8 min-w-0">
        <div ref={previewBox} className="scroll-mt-24 rounded-2xl bg-[#eef4f0] p-5 sm:p-8 flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-3 min-h-11">
            <h2 className="font-display text-xl font-bold text-gray-900">
              {shown.cardNo === null ? "Preview" : `ID Card ${formatCardNo(shown.cardNo)}`}
            </h2>
            {saved ? (
              <DownloadButton content={saved.content} showToast={showToast} />
            ) : (
              <p className="text-sm text-[#587064]">Save the card to download its PDF.</p>
            )}
          </div>
          <div className="flex justify-center">
            <CardFace card={shown} />
          </div>
          {saved && !saved.content.phone && (
            <form onSubmit={addPhone} className="flex flex-wrap items-end gap-3">
              <label className="flex-1 min-w-52 flex flex-col gap-1.5 text-sm font-semibold text-gray-700">
                This card has no contact number yet
                <input
                  key={saved.id}
                  type="tel"
                  name="phone"
                  required
                  pattern={PHONE_PATTERN}
                  title="At least 10 digits"
                  placeholder="e.g. 99068XXXXX"
                  className={`${inputClass} font-normal`}
                />
              </label>
              <button
                type="submit"
                disabled={busyId !== null}
                className="bg-[#12372a] text-white px-5 py-3 rounded-xl font-bold text-sm hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                Add number
              </button>
            </form>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <h2 className="font-display text-xl font-bold text-gray-900">
            Saved ID Cards <span className="text-gray-500 font-normal text-base">({cards.length})</span>
          </h2>
          {loadingCards && cards.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-2xl p-4 h-20 animate-pulse" />
          ) : cards.length === 0 ? (
            <div className="flex flex-col items-center py-14 bg-white border border-gray-200 rounded-2xl">
              <IdCardIcon size={40} className="mb-3 text-gray-300" />
              <p className="font-medium text-gray-500">No ID cards yet. Fill in the form to make the first one.</p>
            </div>
          ) : (
            <ul className="flex flex-col gap-3 max-h-[640px] overflow-y-auto pr-1">
              {cards.map((card) => (
                <li
                  key={card.id}
                  className={`bg-white border rounded-2xl p-3 sm:p-4 flex items-center gap-2 sm:gap-3 ${
                    saved?.id === card.id ? "border-[#12372a]" : "border-gray-200"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => openCard(card)}
                    aria-label={`Show ID card of ${card.name}`}
                    className="flex-1 min-w-0 flex items-center gap-4 text-left rounded-xl"
                  >
                    {thumbs[card.photo_path] ? (
                      <img src={thumbs[card.photo_path]} alt="" className="w-12 h-14 rounded-lg object-cover shrink-0 bg-gray-100" />
                    ) : (
                      <span className="w-12 h-14 rounded-lg shrink-0 bg-gray-100" />
                    )}
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-gray-800 truncate">{card.name}</span>
                      <span className="block text-xs text-gray-500 mt-1 truncate">
                        {formatCardNo(card.card_no)}, issued {formatIssueDate(card.issued_on)}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => withCard(card, downloadIdCard)}
                    aria-label={`Download ID card of ${card.name}`}
                    className="shrink-0 h-11 px-3 sm:px-4 rounded-xl bg-[#e8fccd] text-[#12372a] text-sm font-semibold flex items-center gap-2 hover:bg-[#bcff5f] transition-colors disabled:opacity-50"
                  >
                    {busyId === card.id ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                    <span className="hidden sm:inline">PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeCard(card)}
                    aria-label={`Remove ID card of ${card.name}`}
                    className="shrink-0 w-11 h-11 flex items-center justify-center rounded-xl text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                  >
                    <Trash2 size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function CropView({ photo }: { photo: CanvasImageSource | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (photo && canvas) canvas.getContext("2d")!.drawImage(photo, 0, 0, canvas.width, canvas.height);
  }, [photo]);
  return <canvas ref={ref} width={256} height={Math.round(256 / PHOTO_RATIO)} className="w-full h-full pointer-events-none" />;
}

function DownloadButton({ content, showToast }: { content: IdCardContent; showToast: ShowToast }) {
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      await downloadIdCard(content);
    } catch (err) {
      showToast(errorText(err), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={download}
      disabled={busy}
      className="h-11 px-5 rounded-xl bg-[#12372a] text-white text-sm font-bold flex items-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-50"
    >
      {busy ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
      Download PDF
    </button>
  );
}
