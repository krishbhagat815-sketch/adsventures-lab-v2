import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { Upload } from 'lucide-react';
import React, { useState } from 'react';
import { storage } from '../firebase';
import type { AssetVersion } from '../types';

interface FileUploaderProps {
  workflowId: string;
  kind: AssetVersion['kind'];
  onUploaded: (meta: { kind: AssetVersion['kind']; fileName: string; url: string; note?: string }) => Promise<void>;
}

export function FileUploader({ workflowId, kind, onUploaded }: FileUploaderProps) {
  const [progress, setProgress] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setProgress(5);

    try {
      if (storage) {
        const storageRef = ref(storage, `workflows/${workflowId}/${Date.now()}_${file.name}`);
        const task = uploadBytesResumable(storageRef, file);
        await new Promise<void>((resolve, reject) => {
          task.on(
            'state_changed',
            (snap) => setProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100)),
            reject,
            () => resolve()
          );
        });
        const url = await getDownloadURL(storageRef);
        await onUploaded({ kind, fileName: file.name, url, note: note.trim() || undefined });
      } else {
        // Safe local preview fallback when Firebase Storage keys are not configured
        const url = URL.createObjectURL(file);
        setProgress(100);
        await onUploaded({
          kind,
          fileName: file.name,
          url,
          note: note.trim() || 'Uploaded in local demo mode (connect Firebase Storage in .env for cloud persistence)',
        });
      }
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setTimeout(() => setProgress(null), 600);
      e.target.value = '';
    }
  };

  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Version note (optional)"
          className="field-input flex-1 min-w-[160px] py-1.5 text-xs"
        />
        <label className="btn-secondary cursor-pointer py-1.5 text-xs">
          <Upload className="h-3.5 w-3.5" />
          Upload {kind.replace(/_/g, ' ')}
          <input type="file" accept="video/*,image/*,.pdf" onChange={handleFile} className="hidden" />
        </label>
      </div>
      {progress !== null && (
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
          <div className="h-full bg-blue-600 transition-all" style={{ width: `${progress}%` }} />
        </div>
      )}
      {error && <p className="mt-1.5 text-xs font-medium text-rose-600">{error}</p>}
    </div>
  );
}
