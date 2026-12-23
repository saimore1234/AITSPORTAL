import { useToast } from '../../../context/ToastContext'
import { useCallback, useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { Camera, FileText, ImagePlus, Trash2, X } from 'lucide-react';
import { apiClient } from '../../../api/client';

export type AttachmentInfo = { id: number; category: string; name: string; contentType: string; size: number; hasThumb: boolean; uploadedBy: string; uploadedAt: string; equipmentId?: number | null };

/** Images are protected by the API, so a plain <img src> (no Authorization header) cannot load them: fetch the bytes and show a local URL. */
export function useProtectedImage(path: string | null) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!path) { setUrl(undefined); return; }
    let revoked = false; let made: string | undefined;
    apiClient.get(path, { responseType: 'blob' }).then(r => {
      if (revoked) return;
      made = URL.createObjectURL(r.data as Blob); setUrl(made);
    }).catch(() => setUrl(undefined));
    return () => { revoked = true; if (made) URL.revokeObjectURL(made); };
  }, [path]);
  return url;
}

export function Thumb({ id, alt, className }: { id: number | null | undefined; alt: string; className?: string }) {
  const url = useProtectedImage(id ? `/service/attachments/${id}/thumb` : null);
  return url ? <img src={url} alt={alt} className={className ?? 'h-16 w-16 rounded-md object-cover'} />
    : <span className={(className ?? 'h-16 w-16 rounded-md') + ' inline-flex items-center justify-center bg-surface-muted text-ink-secondary text-xs'} aria-hidden>{id ? '…' : 'No photo'}</span>;
}

/** Phone cameras produce 5–12 MB photos. Shrink to 2000 px and re-encode before sending; the server re-encodes again and removes location data. */
export async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 1_500_000) { bitmap.close(); return file; }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob: Blob | null = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.82));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

const sizeText = (n: number) => n > 1_048_576 ? (n / 1_048_576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const messageOf = (e: unknown) => isAxiosError(e) ? (e.response?.data?.message as string | undefined) ?? e.message : 'Upload failed.';

type Props = {
  entityType: 'Customer' | 'Item' | 'Equipment' | 'Ticket' | 'Amc' | 'Document';
  entityId: number | string;
  category: string;                 // Photo, Logo, Manual, NamePlate, Complaint, BeforeService, ...
  title: string;
  canUpload: boolean;
  canRemove?: boolean;
  allowPdf?: boolean;               // manuals and documents
  equipmentId?: number;
  onChange?: () => void;
};

/** Photograph gallery with camera capture, several files at once, preview and removal. Files are validated again on the server. */
export function AttachmentGallery({ entityType, entityId, category, title, canUpload, canRemove, allowPdf, equipmentId, onChange }: Props) {
  const [items, setItems] = useState<AttachmentInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<AttachmentInfo>();
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const load = useCallback(() => {
    apiClient.get('/service/attachments', { params: { entityType, entityId, category } })
      .then(r => setItems(r.data.data)).catch(e => setError(messageOf(e)));
  }, [entityType, entityId, category]);
  useEffect(load, [load]);

  const {show}=useToast()
  async function send(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true); setError('');
    try {
      const form = new FormData();
      form.append('entityType', entityType); form.append('entityId', String(entityId)); form.append('category', category);
      if (equipmentId) form.append('equipmentId', String(equipmentId));
      for (const f of Array.from(list).slice(0, 10)) form.append('files', await compressImage(f));
      await apiClient.post('/service/attachments', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 180_000 });
      show({variant:'success',title:'Upload complete'})
      load(); onChange?.();
    } catch (e) { show({variant:'error',title:messageOf(e)}); }
    finally { setBusy(false); if (camera.current) camera.current.value = ''; if (picker.current) picker.current.value = ''; }
  }
  async function remove(a: AttachmentInfo) {
    if (!window.confirm(`Remove ${a.name}?`)) return;
    try { await apiClient.delete(`/service/attachments/${a.id}`); load(); onChange?.(); } catch (e) { setError(messageOf(e)); }
  }

  return (
    <section className="space-y-2" aria-label={title}>
      <div className="field-title">
        <h3 className="font-semibold">{title} <span className="text-ink-secondary font-normal">({items.length})</span></h3>
        {canUpload && <div className="flex gap-2">
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => camera.current?.click()}><Camera size={15} />Take photo</button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => picker.current?.click()}><ImagePlus size={15} />{allowPdf ? 'Add files' : 'Add photos'}</button>
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={e => void send(e.target.files)} />
          <input ref={picker} type="file" multiple accept={allowPdf ? 'image/jpeg,image/png,image/webp,application/pdf' : 'image/jpeg,image/png,image/webp'} hidden onChange={e => void send(e.target.files)} />
        </div>}
      </div>
      {busy && <p className="text-sm text-ink-secondary" role="status">Uploading…</p>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {!items.length && !busy && <p className="text-sm text-ink-secondary">No files yet.</p>}
      <div className="flex flex-wrap gap-2">
        {items.map(a => <figure key={a.id} className="relative m-0">
          {a.contentType === 'application/pdf'
            ? <button type="button" className="h-16 w-24 rounded-md border border-line flex flex-col items-center justify-center text-xs gap-1" onClick={() => void download(a)}><FileText size={18} />{sizeText(a.size)}</button>
            : <button type="button" onClick={() => setPreview(a)} aria-label={`Open ${a.name}`}><Thumb id={a.id} alt={a.name} /></button>}
          {canRemove && <button type="button" aria-label={`Remove ${a.name}`} className="absolute -top-1 -right-1 rounded-full bg-white shadow p-0.5" onClick={() => void remove(a)}><Trash2 size={13} /></button>}
        </figure>)}
      </div>
      {preview && <Preview a={preview} onClose={() => setPreview(undefined)} />}
    </section>
  );
}

async function download(a: AttachmentInfo) {
  const r = await apiClient.get(`/service/attachments/${a.id}/file`, { responseType: 'blob' });
  const url = URL.createObjectURL(r.data as Blob);
  const link = document.createElement('a'); link.href = url; link.download = a.name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Preview({ a, onClose }: { a: AttachmentInfo; onClose: () => void }) {
  const url = useProtectedImage(`/service/attachments/${a.id}/file`);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={a.name} className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div className="max-h-full max-w-full" onClick={e => e.stopPropagation()}>
        <button type="button" className="absolute top-3 right-3 rounded-full bg-white p-2" aria-label="Close" onClick={onClose}><X size={18} /></button>
        {url ? <img src={url} alt={a.name} className="max-h-[90vh] max-w-[95vw] rounded-md" /> : <p className="text-white">Loading…</p>}
        <p className="text-white text-sm mt-2">{a.name} · {sizeText(a.size)} · {a.uploadedBy}</p>
      </div>
    </div>
  );
}
