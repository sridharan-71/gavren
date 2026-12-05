// Inspection photos: validated by magic bytes, stored as bytea, served only within the enterprise (or via a buyer link).
import type { Db } from "@/server/db/client";
import { ApiError } from "@/server/http";

// 4 MB: hosted serverless functions reject request bodies above ~4.5 MB (multipart overhead included).
// The browser resizes photos before upload, so normal phone photos are far below this.
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
export type PhotoMime = "image/jpeg" | "image/png" | "image/webp";

/** Detects JPEG / PNG / WebP from the first bytes. Returns null for anything else. */
export function sniffImage(b: Uint8Array): PhotoMime | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return "image/png";
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

/** Validates an upload. Throws VALIDATION with a plain message. */
export function validatePhoto(bytes: Uint8Array, declaredType: string | undefined): PhotoMime {
  if (bytes.length === 0) throw new ApiError("VALIDATION", "The photo is empty.");
  if (bytes.length > MAX_PHOTO_BYTES) throw new ApiError("VALIDATION", "The photo is larger than 4 MB. Please take a smaller photo.");
  const mime = sniffImage(bytes);
  if (!mime) throw new ApiError("VALIDATION", "Only JPEG, PNG or WebP photos are accepted.");
  const d = (declaredType ?? "").toLowerCase();
  if (d && d !== "application/octet-stream" && d !== mime && !(d === "image/jpg" && mime === "image/jpeg")) {
    throw new ApiError("VALIDATION", "The file content does not match its type.");
  }
  return mime;
}

/**
 * Removes camera metadata that can reveal where a photo was taken (EXIF/XMP incl. GPS).
 * JPEG: drops APP1 (EXIF/XMP) and APP13 (IPTC) segments. PNG: drops eXIf, tEXt, iTXt and zTXt chunks.
 * WebP is returned unchanged (browsers re-encode uploads to JPEG before sending).
 */
export function stripImageMetadata(b: Uint8Array, mime: PhotoMime): Uint8Array {
  if (mime === "image/jpeg") {
    const out: number[] = [0xff, 0xd8];
    let i = 2;
    while (i + 4 <= b.length && b[i] === 0xff) {
      const marker = b[i + 1];
      if (marker === 0xda) break; // start of scan: the rest is image data
      const len = (b[i + 2] << 8) | b[i + 3];
      if (len < 2 || i + 2 + len > b.length) return b; // malformed; keep original rather than corrupt it
      if (marker !== 0xe1 && marker !== 0xed) for (let k = i; k < i + 2 + len; k++) out.push(b[k]);
      i += 2 + len;
    }
    const head = Uint8Array.from(out);
    const res = new Uint8Array(head.length + (b.length - i));
    res.set(head, 0); res.set(b.subarray(i), head.length);
    return res;
  }
  if (mime === "image/png") {
    const parts: Uint8Array[] = [b.subarray(0, 8)];
    let i = 8;
    while (i + 12 <= b.length) {
      const len = ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
      const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
      const end = i + 12 + len;
      if (end > b.length) return b;
      if (!["eXIf", "tEXt", "iTXt", "zTXt"].includes(type)) parts.push(b.subarray(i, end));
      i = end;
      if (type === "IEND") break;
    }
    const total = parts.reduce((n, p) => n + p.length, 0);
    const res = new Uint8Array(total); let o = 0;
    for (const p of parts) { res.set(p, o); o += p.length; }
    return res;
  }
  return b;
}

export async function savePhoto(db: Db, enterpriseId: string, lotId: string, rawBytes: Uint8Array, declaredType: string | undefined, findingId?: string | null) {
  const mime = validatePhoto(rawBytes, declaredType);
  const bytes = stripImageMetadata(rawBytes, mime);
  return db.transaction(async (tx) => {
    const lot = (await tx.query<{ id: string }>(
      `select l.id from inspection_lot l join orders o on o.id = l.order_id where l.id = $1 and o.enterprise_id = $2`, [lotId, enterpriseId])).rows[0];
    if (!lot) throw new ApiError("NOT_FOUND", "Inspection not found.");
    const count = (await tx.query<{ c: number }>(`select count(*)::int c from inspection_photo where lot_id = $1`, [lotId])).rows[0].c;
    if (count >= 12) throw new ApiError("CONFLICT", "This lot already has 12 photos.");
    const p = (await tx.query<{ id: string }>(
      `insert into inspection_photo(lot_id, mime, size_bytes, bytes) values ($1,$2,$3,$4) returning id`, [lotId, mime, bytes.length, bytes])).rows[0];
    if (findingId) {
      const u = await tx.query<{ id: string }>(`update defect_finding set photo_id = $1 where id = $2 and lot_id = $3 returning id`, [p.id, findingId, lotId]);
      if (!u.rows.length) throw new ApiError("VALIDATION", "That finding is not part of this inspection.", [{ path: "findingId", message: "Unknown finding" }]);
    }
    return { id: p.id, lotId, mime, sizeBytes: bytes.length };
  });
}

function toBytes(v: unknown): Uint8Array {
  if (v instanceof Uint8Array) return v;
  if (typeof v === "string" && v.startsWith("\\x")) return Uint8Array.from(Buffer.from(v.slice(2), "hex"));
  throw new Error("Unexpected bytea value");
}

/** Staff access: photo of a lot of this enterprise. */
export async function getPhoto(db: Db, enterpriseId: string, photoId: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
  const r = (await db.query<{ mime: string; bytes: unknown }>(
    `select p.mime, p.bytes from inspection_photo p join inspection_lot l on l.id = p.lot_id join orders o on o.id = l.order_id
      where p.id = $1 and o.enterprise_id = $2`, [photoId, enterpriseId])).rows[0];
  return r ? { mime: r.mime, bytes: toBytes(r.bytes) } : null;
}

/** Buyer access: photo must belong to a lot of the order the link points to. */
export async function getPhotoForOrder(db: Db, orderId: string, photoId: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
  const r = (await db.query<{ mime: string; bytes: unknown }>(
    `select p.mime, p.bytes from inspection_photo p join inspection_lot l on l.id = p.lot_id
      where p.id = $1 and l.order_id = $2 and l.result <> 'pending'`, [photoId, orderId])).rows[0];
  return r ? { mime: r.mime, bytes: toBytes(r.bytes) } : null;
}

export function photoResponse(p: { mime: string; bytes: Uint8Array }, cache: "private" | "no-store" = "private") {
  return new Response(Buffer.from(p.bytes), {
    status: 200,
    headers: {
      "Content-Type": p.mime, "Content-Length": String(p.bytes.length), "X-Content-Type-Options": "nosniff",
      "Cache-Control": cache === "private" ? "private, max-age=300" : "no-store", "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
