"use client";
import { useRef, useState } from "react";
import { Camera } from "lucide-react";
import { Alert, Btn, useToast } from "@/components/ui";
import type { LotView } from "@/server/quality/types";
import { api, errText } from "./api";
import { compressImage } from "./compressImage";

export function PhotoUpload({ lot, onUploaded }: { lot: LotView; onUploaded: () => void }) {
  const toast = useToast();
  const ref = useRef<HTMLInputElement>(null);
  const [findingId, setFindingId] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [count, setCount] = useState(0);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setErr(null);
    try {
      for (const original of Array.from(files)) {
        const f = await compressImage(original);
        if (f.size > 4 * 1024 * 1024) throw new Error(`${original.name} is still larger than 4 MB after resizing.`);
        const fd = new FormData();
        fd.append("file", f);
        if (findingId) fd.append("findingId", findingId);
        await api(`/api/inspections/${lot.id}/photos`, { method: "POST", body: fd });
        setCount((c) => c + 1);
      }
      toast("Photo saved"); onUploaded();
    } catch (e) { setErr(e instanceof Error && !("code" in e) ? e.message : errText(e)); }
    finally { setBusy(false); if (ref.current) ref.current.value = ""; }
  };

  const withDefects = lot.findings.filter((f) => f.count > 0);
  return (
    <div className="rounded-lg border border-line p-3">
      <div className="text-[13px] font-semibold text-ink">Photos as proof</div>
      <p className="text-[12px] text-muted">JPEG, PNG or WebP. Photos are resized before upload and location data is removed. Buyers with a link see these photos.</p>
      {withDefects.length > 0 && (
        <label className="mt-2 block text-[13px]">
          <span className="mb-1 block text-muted">Photo shows (optional)</span>
          <select value={findingId} onChange={(e) => setFindingId(e.target.value)} className="h-11 w-full rounded-lg border border-line bg-white px-2.5 text-sm">
            <option value="">The lot in general</option>
            {withDefects.map((f) => <option key={f.id} value={f.id}>{f.label} ({f.count})</option>)}
          </select>
        </label>
      )}
      <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple className="hidden" onChange={(e) => upload(e.target.files)} />
      <div className="mt-2 flex items-center gap-2">
        <Btn kind="secondary" onClick={() => ref.current?.click()} disabled={busy} className="h-11"><Camera className="h-4 w-4" aria-hidden />{busy ? "Uploading…" : "Take or add photo"}</Btn>
        {count > 0 && <span className="text-[12px] text-ok">{count} uploaded</span>}
      </div>
      {err && <div className="mt-2"><Alert title="Photo not saved">{err}</Alert></div>}
    </div>
  );
}
