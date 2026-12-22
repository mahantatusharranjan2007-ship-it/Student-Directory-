import React, { useCallback, useEffect, useState } from 'react';
import Cropper, { Area } from 'react-easy-crop';
import { RotateCw, RotateCcw, X } from 'lucide-react';

interface CoverCropModalProps {
  imageSrc: string;
  currentIndex: number;
  totalCount: number;
  isUploading: boolean;
  mode?: 'upload' | 'edit';
  errorMessage?: string | null;
  onCancel: () => void;
  onUseOriginal?: () => void;
  onApply: (croppedDataUrl: string) => void;
}

const ASPECT_PRESETS: Array<{ label: string; value: number | 'original' }> = [
  { label: 'Original', value: 'original' },
  { label: '16:9', value: 16 / 9 },
  { label: '4:3', value: 4 / 3 },
  { label: '3:1', value: 3 / 1 },
  { label: '1:1', value: 1 },
];

function createImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!url.startsWith('data:') && !url.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.addEventListener('load', () => resolve(img));
    img.addEventListener('error', (error) => reject(error));
    img.src = url;
  });
}

function getRadianAngle(degreeValue: number) {
  return (degreeValue * Math.PI) / 180;
}

function rotateSize(width: number, height: number, rotation: number) {
  const rotRad = getRadianAngle(rotation);
  return {
    width: Math.abs(Math.cos(rotRad) * width) + Math.abs(Math.sin(rotRad) * height),
    height: Math.abs(Math.sin(rotRad) * width) + Math.abs(Math.cos(rotRad) * height),
  };
}

async function getCroppedRotatedImg(
  imageSrc: string,
  pixelCrop: Area,
  rotation = 0,
  maxWidth = 1920,
  quality = 0.85
): Promise<string> {
  const image = await createImage(imageSrc);
  const rotCanvas = document.createElement('canvas');
  const rotCtx = rotCanvas.getContext('2d');
  if (!rotCtx) throw new Error('Canvas 2D context unavailable.');

  const rotRad = getRadianAngle(rotation);
  const { width: bBoxWidth, height: bBoxHeight } = rotateSize(image.width, image.height, rotation);

  rotCanvas.width = bBoxWidth;
  rotCanvas.height = bBoxHeight;

  rotCtx.translate(bBoxWidth / 2, bBoxHeight / 2);
  rotCtx.rotate(rotRad);
  rotCtx.translate(-image.width / 2, -image.height / 2);
  rotCtx.drawImage(image, 0, 0);

  let outWidth = Math.max(1, Math.round(pixelCrop.width));
  let outHeight = Math.max(1, Math.round(pixelCrop.height));
  if (outWidth > maxWidth) {
    outHeight = Math.max(1, Math.round((outHeight * maxWidth) / outWidth));
    outWidth = maxWidth;
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outWidth;
  outCanvas.height = outHeight;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) throw new Error('Output canvas context unavailable.');

  outCtx.drawImage(
    rotCanvas,
    Math.round(pixelCrop.x),
    Math.round(pixelCrop.y),
    Math.round(pixelCrop.width),
    Math.round(pixelCrop.height),
    0,
    0,
    outWidth,
    outHeight
  );

  return outCanvas.toDataURL('image/jpeg', quality);
}

export default function CoverCropModal({
  imageSrc,
  currentIndex,
  totalCount,
  isUploading,
  mode = 'upload',
  errorMessage,
  onCancel,
  onUseOriginal,
  onApply,
}: CoverCropModalProps) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [selectedAspect, setSelectedAspect] = useState<number | 'original'>('original');
  const [naturalAspect, setNaturalAspect] = useState<number>(16 / 9);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const isRemote = !imageSrc.startsWith('data:') && !imageSrc.startsWith('blob:');

  useEffect(() => {
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
    setSelectedAspect('original');
    setCroppedAreaPixels(null);

    let active = true;
    createImage(imageSrc)
      .then((img) => {
        if (active && img.naturalWidth && img.naturalHeight) {
          setNaturalAspect(img.naturalWidth / img.naturalHeight);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [imageSrc]);

  const effectiveAspect =
    selectedAspect === 'original'
      ? rotation % 180 === 0
        ? naturalAspect
        : 1 / naturalAspect
      : selectedAspect;

  const onCropComplete = useCallback((_croppedArea: Area, areaPixels: Area) => {
    setCroppedAreaPixels(areaPixels);
  }, []);

  const handleReset = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
    setSelectedAspect('original');
  };

  const handleApplyClick = async () => {
    if (!croppedAreaPixels || isProcessing || isUploading) return;
    setIsProcessing(true);
    setLocalError(null);
    try {
      const dataUrl = await getCroppedRotatedImg(imageSrc, croppedAreaPixels, rotation, 1920, 0.85);
      onApply(dataUrl);
    } catch (err: any) {
      console.error('Cover crop export error:', err);
      setLocalError('Could not process this image for editing (it may block cross-origin editing). Try re-uploading it.');
    } finally {
      setIsProcessing(false);
    }
  };

  const busy = isUploading || isProcessing;
  const displayError = errorMessage || localError;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-3 sm:p-4">
      <div className="bg-white rounded-2xl w-full max-w-2xl overflow-hidden flex flex-col h-[88vh] max-h-[720px] shadow-2xl">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              {mode === 'edit' ? 'Edit Cover Photo' : 'Crop & Adjust Cover Photo'}
              {totalCount > 1 && (
                <span className="ml-2 text-sm font-medium text-slate-500">
                  ({currentIndex + 1} of {totalCount})
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-500">Drag to reposition, scroll or slide to zoom.</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-40"
            aria-label="Cancel cover crop"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="relative flex-grow bg-slate-950">
          <Cropper
            image={imageSrc}
            crop={crop}
            zoom={zoom}
            rotation={rotation}
            aspect={effectiveAspect}
            showGrid
            mediaProps={isRemote ? { crossOrigin: 'anonymous' } : undefined}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onRotationChange={setRotation}
            onCropComplete={onCropComplete}
          />
        </div>

        <div className="p-4 border-t border-slate-200 space-y-3 bg-white">
          {/* Aspect Ratio Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-slate-500 mr-1.5">Ratio</span>
            {ASPECT_PRESETS.map((preset) => {
              const active = selectedAspect === preset.value;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setSelectedAspect(preset.value)}
                  disabled={busy}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {/* Zoom + Rotate + Reset */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center flex-1 min-w-[180px] gap-2.5">
              <span className="text-xs font-medium text-slate-500">Zoom</span>
              <input
                type="range"
                value={zoom}
                min={1}
                max={3}
                step={0.05}
                aria-label="Zoom cover photo"
                onChange={(e) => setZoom(Number(e.target.value))}
                disabled={busy}
                className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
              />
              <span className="text-xs tabular-nums text-slate-600 w-9 text-right">
                {zoom.toFixed(1)}x
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                disabled={busy}
                className="flex items-center gap-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 px-2.5 py-1.5 rounded-lg transition-colors disabled:opacity-40"
                title="Rotate 90 degrees"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Rotate
              </button>
              <button
                type="button"
                onClick={handleReset}
                disabled={busy}
                className="flex items-center gap-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 px-2.5 py-1.5 rounded-lg transition-colors disabled:opacity-40"
                title="Reset crop and rotation"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            </div>
          </div>

          {displayError && (
            <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
              {displayError}
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="px-3.5 py-2 text-sm text-slate-600 font-medium hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-40"
            >
              {mode === 'upload' && totalCount > 1 ? 'Skip' : 'Cancel'}
            </button>
            {mode === 'upload' && onUseOriginal && (
              <button
                type="button"
                onClick={onUseOriginal}
                disabled={busy}
                className="px-3.5 py-2 text-sm bg-slate-100 hover:bg-slate-200 text-slate-800 font-medium rounded-lg transition-colors disabled:opacity-40"
              >
                Use Original
              </button>
            )}
            <button
              type="button"
              onClick={handleApplyClick}
              disabled={busy || !croppedAreaPixels}
              className="px-4 py-2 text-sm bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg transition-colors disabled:opacity-60"
            >
              {busy ? (mode === 'edit' ? 'Saving...' : 'Uploading...') : mode === 'edit' ? 'Save Changes' : 'Crop & Upload'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
