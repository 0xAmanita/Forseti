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
        style={{
          background: dragOver ? '#1e3a5f' : '#0f172a',
          border: `2px dashed ${dragOver ? '#38bdf8' : '#334155'}`,
          borderRadius: 10,
          padding: '24px 20px',
          textAlign: 'center',
          cursor: disabled ? 'not-allowed' : 'pointer',
          transition: 'border-color 0.15s, background 0.15s',
        }}
      >
        <p style={{ margin: '0 0 6px 0', fontSize: 14, color: '#e2e8f0', fontWeight: 600 }}>
          Upload documents
        </p>
        <p style={{ margin: '0 0 10px 0', fontSize: 12, color: '#94a3b8' }}>
          Drag &amp; drop files here, or{' '}
          <button
            type="button"
            disabled={disabled}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#38bdf8',
              padding: 0,
              fontSize: 12,
              fontWeight: 600,
              cursor: disabled ? 'not-allowed' : 'pointer',
              textDecoration: 'underline',
            }}
          >
            Browse files
          </button>
        </p>
        <p style={{ margin: 0, fontSize: 11, color: '#64748b' }}>
          PDF, JPG, PNG · Maximum {formatBytes(maxSizeBytes)}
        </p>
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple={multiple}
        accept={accept.join(',')}
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length) handleFiles(files);
          e.target.value = '';
        }}
      />

      {queue.length > 0 && (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {queue.map((item) => (
            <div
              key={item.id}
              style={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8, padding: '10px 12px' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 12, color: '#e2e8f0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.file.name}
                </span>
                <button
                  type="button"
                  onClick={() => removeItem(item.id)}
                  disabled={item.status === 'uploading'}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: item.status === 'uploading' ? '#475569' : '#94a3b8',
                    fontSize: 16,
                    lineHeight: 1,
                    padding: '0 2px',
                    cursor: item.status === 'uploading' ? 'not-allowed' : 'pointer',
                    marginLeft: 8,
                  }}
                  title="Remove"
                >
                  &times;
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {item.status === 'uploading' && (
                  <div style={{ flex: 1, height: 6, background: '#1e293b', borderRadius: 3, overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${item.progress}%`,
                        background: '#38bdf8',
                        borderRadius: 3,
                        transition: 'width 0.15s ease',
                      }}
                    />
                  </div>
                )}

                {item.status === 'uploading' && (
                  <span style={{ fontSize: 11, color: '#94a3b8', minWidth: 30, textAlign: 'right' }}>
                    {item.progress}%
                  </span>
                )}

                {item.status === 'error' && (
                  <div style={{ flex: 1 }}>
                    <p style={{ margin: 0, fontSize: 12, color: '#fca5a5' }}>{item.error}</p>
                    <button
                      type="button"
                      onClick={() => runUpload(item)}
                      style={{
                        marginTop: 4,
                        background: '#1e293b',
                        border: '1px solid #475569',
                        borderRadius: 4,
                        color: '#94a3b8',
                        padding: '4px 10px',
                        fontSize: 11,
                        cursor: 'pointer',
                      }}
                    >
                      Retry
                    </button>
                  </div>
                )}

                {item.status === 'success' && (
                  <span style={{ fontSize: 12, color: '#86efac', minWidth: 60, textAlign: 'right' }}>Uploaded</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {activeCount === 0 && queue.some((it) => it.status === 'success') && (
        <p style={{ fontSize: 11, color: '#64748b', margin: '8px 0 0 0' }}>
          Attached for {queue.filter((it) => it.status === 'success').length} file(s).
        </p>
      )}
    </div>
  );
}