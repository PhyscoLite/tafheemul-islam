import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.");
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export const GALLERY_SCHEMA = "public";
export const GALLERY_TABLE = "gallery_items";
export const GALLERY_BUCKET = "gallery-images";
export const DONATIONS_TABLE = "donations";
export const CONTACT_TABLE = "contact_messages";
export const OFFLINE_TABLE = "offline_donations";

export type GalleryItem = {
    id: string;
    file_path: string;
    caption: string;
    category: string;
    sort_order: number;
    created_at: string;
    media_type: 'image' | 'video' | 'pdf';
};

export type Donation = {
    id: string;
    name: string;
    phone: string;
    email: string;
    created_at: string;
};

export type ContactMessage = {
    id: string;
    name: string;
    email: string;
    subject: string;
    message: string;
    created_at: string;
};

export type OfflineDonation = {
    id: string;
    name: string;
    phone: string;
    amount: number;
    purpose: string;
    donation_date: string;
    address: string;
    created_at: string;
};

export const GALLERY_VIDEO_BUCKET = "gallery-videos";
export const PARTNERS_TABLE = "partners";
export const PARTNERS_BUCKET = "partner-photos";

export type Partner = {
    id: string;
    name: string;
    description: string;
    photo_path: string;
    created_at: string;
};

// New uploads are stored as full Cloudinary URLs; older rows hold a file name in a Supabase bucket.
function mediaUrl(bucket: string, path: string) {
    return path.startsWith("https://") ? path : supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

// Cloudinary picks the smallest format each browser supports, which also makes iPhone HEIC photos viewable.
const imageUrl = (bucket: string, path: string) =>
    mediaUrl(bucket, path).replace("/image/upload/", "/image/upload/c_limit,f_auto,q_auto,w_1600/");

export const getGalleryImageUrl = (path: string) => imageUrl(GALLERY_BUCKET, path);
export const getPartnerPhotoUrl = (path: string) => imageUrl(PARTNERS_BUCKET, path);
export const getGalleryVideoUrl = (path: string) => mediaUrl(GALLERY_VIDEO_BUCKET, path);
// Older PDFs live in the same bucket as images.
export const getGalleryPdfUrl = (path: string) => mediaUrl(GALLERY_BUCKET, path);

export const ID_CARDS_TABLE = "id_cards";

export type IdCard = {
    id: string;
    card_no: number;
    name: string;
    /** Only on cards made before contact numbers replaced it. */
    age: number | null;
    address: string;
    /** Null on those older cards until someone adds it. */
    phone: string | null;
    /** Private photo id, opened through a signed link. */
    photo_path: string;
    issued_on: string;
    created_at: string;
};
