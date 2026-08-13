import React, { useCallback, useRef, useState } from 'react';

export interface FileDropzoneProps {
  onUpload: (
    file: File,
    reportProgress: (percent: number) => void
  ) => Promise<void>;
  accept?: string[];
  maxSizeBytes?: number;
  disabled?: boolean;
  multiple?: boolean;
}

type Status = 'idle' | 'uploading' | 'success' | 'error';

interface QueueItem {
  id: string;
  file: File;
  status: Status;
  progress: number;
  error?: string;
}

const DEFAULT_ACCEPT = ['application/pdf', 'image/jpeg', 'image/png'];
const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

const formatBytes = (n: number): string => {
  if (isNaN(n) || n < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(n) / Math.log(1024));
  const val = n / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : val >= 100 ? 0 : 1)} ${units[i]}`;
};

let idCounter = 0;

export default function FileDropzone(props: FileDropzoneProps) {
  const { onUpload, multiple = true, disabled = false } = props;
  const accept = props.accept ?? DEFAULT_ACCEPT;
  const maxSizeBytes = props.maxSizeBytes ?? DEFAULT_MAX_BYTES;
  const inputRef = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [dragOver, setDragOver] = useState(false);

  const updateItem = useCallback((id: string, patch: Partial<QueueItem>) => {
    setQueue((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }, []);

  const runUpload = useCallback(
    async (item: QueueItem) => {
      updateItem(item.id, { status: 'uploading', progress: 0, error: undefined });
      try {
        await onUpload(item.file, (percent) =>
          updateItem(item.id, { progress: percent })
        );
        updateItem(item.id, { status: 'success', progress: 100 });
      } catch (err: any) {
        updateItem(item.id, {
          status: 'error',
          error: err?.message || 'Upload failed. Please try again.',
        });
      }
    },
    [onUpload, updateItem]
  );

  const handleFiles = useCallback(
    (files: File[]) => {
      if (disabled) return;
      const newItems: QueueItem[] = [];
      for (const file of files) {
        const id = `f-${++idCounter}`;
        let error: string | undefined;
        if (!accept.includes(file.type)) {
          error = 'File type not supported. Please upload a PDF, JPG, or PNG file.';
        } else if (file.size > maxSizeBytes) {
          error = 'File is too large. Maximum file size is 10 MB.';
        }
        if (error) {
          newItems.push({ id, file, status: 'error', progress: 0, error });
        } else {
          newItems.push({ id, file, status: 'idle', progress: 0 });
        }
      }
      setQueue((prev) => [...prev, ...newItems]);
      for (const item of newItems) {
        if (item.status === 'idle') {
          void runUpload(item);
        }
      }
    },
    [accept, maxSizeBytes, disabled, runUpload]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      if (disabled) return;
      const files = Array.from(e.dataTransfer.files || []);
      handleFiles(files);
    },
    [handleFiles, disabled]
  );

  const removeItem = useCallback(
    (id: string) => {
      setQueue((prev) => prev.filter((it) => it.id !== id));
    },
    []
  );

  const activeCount = queue.filter((it) => it.status === 'uploading').length;

  return (
    <div>
      <div
        onClick={() => !disabled && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        className={[
          'rounded-[10px] px-5 py-6 text-center transition-colors duration-150',
          dragOver ? 'bg-[#1e3a5f] border-2 border-dashed border-sky-400' : 'bg-slate-950 border-2 border-dashed border-slate-700',
          disabled ? 'cursor-not-allowed' : 'cursor-pointer',
        ].join(' ')}
      >
        <p className="m-0 mb-1.5 text-sm text-slate-200 font-semibold">
          Upload documents
        </p>
        <p className="m-0 mb-2.5 text-xs text-slate-400">
          Drag &amp; drop files here, or{' '}
          <button
            type="button"
            disabled={disabled}
            className="bg-transparent border-none text-sky-400 p-0 text-xs font-semibold underline"
            style={{ cursor: disabled ? 'not-allowed' : 'pointer' }}
          >
            Browse files
          </button>
        </p>
        <p className="m-0 text-[11px] text-slate-500">
          PDF, JPG, PNG · Maximum {formatBytes(maxSizeBytes)}
        </p>
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple={multiple}
        accept={accept.join(',')}
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length) handleFiles(files);
          e.target.value = '';
        }}
      />

      {queue.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {queue.map((item) => (
            <div
              key={item.id}
              className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2.5"
            >
              <div className="flex justify-between items-center mb-1.5">
                <span className="text-xs text-slate-200 overflow-hidden text-ellipsis whitespace-nowrap">
                  {item.file.name}
                </span>
                <button
                  type="button"
                  onClick={() => removeItem(item.id)}
                  disabled={item.status === 'uploading'}
                  className="bg-transparent border-none text-lg leading-none px-0.5 ml-2"
                  style={{
                    color: item.status === 'uploading' ? '#475569' : '#94a3b8',
                    cursor: item.status === 'uploading' ? 'not-allowed' : 'pointer',
                  }}
                  title="Remove"
                >
                  &times;
                </button>
              </div>

              <div className="flex items-center gap-2.5">
                {item.status === 'uploading' && (
                  <div className="flex-1 h-1.5 bg-slate-900 rounded overflow-hidden">
                    <div
                      className="h-full bg-sky-400 rounded transition-all duration-150"
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                )}

                {item.status === 'uploading' && (
                  <span className="text-[11px] text-slate-400 min-w-[30px] text-right">
                    {item.progress}%
                  </span>
                )}

                {item.status === 'error' && (
                  <div className="flex-1">
                    <p className="m-0 text-xs text-red-300">{item.error}</p>
                    <button
                      type="button"
                      onClick={() => runUpload(item)}
                      className="mt-1 bg-slate-900 border border-slate-600 rounded text-slate-400 px-2.5 py-1 text-[11px] cursor-pointer"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {item.status === 'success' && (
                  <span className="text-xs text-green-300 min-w-[60px] text-right">Uploaded</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {activeCount === 0 && queue.some((it) => it.status === 'success') && (
        <p className="text-[11px] text-slate-500 mt-2">
          Attached for {queue.filter((it) => it.status === 'success').length} file(s).
        </p>
      )}
    </div>
  );
}