import { getDb } from "@/server/db/client";
import { ApiError, handle, ok } from "@/server/http";
import { requireSession } from "@/server/auth/session";
import { Uuid } from "@/contracts";
import { MAX_PHOTO_BYTES, savePhoto } from "@/server/quality/photos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/inspections/:id/photos — multipart form: file (JPEG/PNG/WebP ≤ 4 MB), optional findingId. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const s = await requireSession();
  const { id } = await ctx.params;
  if (!Uuid.safeParse(id).success) throw new ApiError("NOT_FOUND", "Inspection not found.");
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_PHOTO_BYTES + 64 * 1024) throw new ApiError("VALIDATION", "The photo is larger than 4 MB. Please take a smaller photo.");
  let form: FormData;
  try { form = await req.formData(); } catch { throw new ApiError("VALIDATION", "Send the photo as multipart form data in a field named 'file'."); }
  const file = form.get("file");
  if (!file || typeof file === "string") throw new ApiError("VALIDATION", "Send the photo in a field named 'file'.", [{ path: "file", message: "Required" }]);
  const findingRaw = form.get("findingId");
  const findingId = typeof findingRaw === "string" && findingRaw ? findingRaw : null;
  if (findingId && !Uuid.safeParse(findingId).success) throw new ApiError("VALIDATION", "findingId must be a UUID.", [{ path: "findingId", message: "Must be a UUID" }]);
  if (file.size > MAX_PHOTO_BYTES) throw new ApiError("VALIDATION", "The photo is larger than 4 MB. Please take a smaller photo.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  return ok(await savePhoto(await getDb(), s.enterpriseId, id, bytes, file.type, findingId), 201);
});
