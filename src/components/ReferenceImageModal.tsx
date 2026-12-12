import { useEffect, useState } from 'react';
import {
  ExternalLink,
  Image as ImageIcon,
  Paperclip,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB limit for local storage safety

export function isSafeImageUrl(url: string | undefined): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:image/')
  );
}

export function readReferenceImageFile(
  file: File,
): Promise<{ name: string; url: string }> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())) {
      reject(new Error('Only PNG, JPEG, or WebP images are supported.'));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      reject(new Error('Reference image must be 5 MB or smaller.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Could not read the selected image file.'));
        return;
      }
      resolve({
        name: file.name,
        url: reader.result,
      });
    };
    reader.onerror = () => {
      reject(new Error('Failed to read the selected image file.'));
    };
    reader.readAsDataURL(file);
  });
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const header = dataUrl.slice(0, commaIdx);
    const body = dataUrl.slice(commaIdx + 1);
    const mimeMatch = header.match(/data:([^;]+)/i);
    const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
    const isBase64 = /;base64/i.test(header);

    if (isBase64) {
      const binary = atob(body);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new Blob([bytes], { type: mime });
    }

    const decoded = decodeURIComponent(body);
    return new Blob([decoded], { type: mime });
  } catch {
    return null;
  }
}

interface ReferenceImageModalProps {
  imageName: string;
  imageUrl: string;
  contextLabel?: string;
  onClose: () => void;
}

export function ReferenceImageModal({
  imageName,
  imageUrl,
  contextLabel,
  onClose,
}: ReferenceImageModalProps) {
  const [zoomPercent, setZoomPercent] = useState(100);
  const [newTabUrl, setNewTabUrl] = useState<string>(imageUrl);

  useEffect(() => {
    if (!isSafeImageUrl(imageUrl)) {
      setNewTabUrl('#');
      return;
    }
    if (!imageUrl.startsWith('data:')) {
      setNewTabUrl(imageUrl);
      return;
    }
    const blob = dataUrlToBlob(imageUrl);
    if (!blob) {
      setNewTabUrl(imageUrl);
      return;
    }
    const objectUrl = URL.createObjectURL(blob);
    setNewTabUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [imageUrl]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleZoomOut = () => setZoomPercent((z) => Math.max(50, z - 25));
  const handleZoomIn = () => setZoomPercent((z) => Math.min(250, z + 25));
  const handleResetZoom = () => setZoomPercent(100);

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/75 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Reference image preview: ${imageName}`}
    >
      <div
        className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Controls Bar */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
              <ImageIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-mono font-semibold text-slate-900 truncate">
                {imageName}
              </div>
              {contextLabel && (
                <div className="text-[11px] text-slate-500 truncate">{contextLabel}</div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center border border-slate-300 rounded-lg bg-white overflow-hidden">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoomPercent <= 50}
                title="Zoom Out"
                className="px-2 py-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 py-1 text-[11px] font-mono font-semibold text-slate-800 border-x border-slate-200 tabular-nums min-w-[46px] text-center">
                {zoomPercent}%
              </span>
              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoomPercent >= 250}
                title="Zoom In"
                className="px-2 py-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleResetZoom}
                title="Reset Zoom (100%)"
                className="px-2 py-1.5 text-slate-600 hover:bg-slate-100 border-l border-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <a
              href={newTabUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open in New Tab</span>
            </a>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close image preview"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Close</span>
            </button>
          </div>
        </div>

        {/* Lightbox Image Viewport */}
        <div className="flex-1 overflow-auto bg-slate-900/95 p-6 flex items-center justify-center min-h-[340px]">
          <img
            src={imageUrl}
            alt={imageName}
            style={{
              width: `${zoomPercent}%`,
              maxWidth: zoomPercent === 100 ? '100%' : 'none',
            }}
            className="rounded-lg shadow-2xl bg-white object-contain transition-[width] duration-150"
          />
        </div>
      </div>
    </div>
  );
}

interface ReferenceImageLinkProps {
  imageName?: string;
  imageUrl?: string;
  contextLabel?: string;
  prefix?: string;
  onRemove?: () => void;
}

export function ReferenceImageLink({
  imageName,
  imageUrl,
  contextLabel,
  prefix,
  onRemove,
}: ReferenceImageLinkProps) {
  const [open, setOpen] = useState(false);

  if (!imageName || !isSafeImageUrl(imageUrl)) return null;

  return (
    <>
      <span
        className="inline-flex items-center gap-1.5 max-w-full"
        onClick={(e) => e.stopPropagation()}
      >
        {prefix && (
          <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
            {prefix}
          </span>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
          title="Click to inspect reference image"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-900 hover:underline cursor-pointer max-w-full text-left"
        >
          <Paperclip className="w-3.5 h-3.5 shrink-0 text-blue-600" />
          <span className="font-mono truncate">{imageName}</span>
        </button>
        {onRemove && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            title={`Remove ${imageName}`}
            aria-label={`Remove ${imageName}`}
            className="p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </span>

      {open && (
        <ReferenceImageModal
          imageName={imageName}
          imageUrl={imageUrl}
          contextLabel={contextLabel}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
