import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface ClassCoverSlideshowProps {
  images: string[];
  alt: string;
  intervalMs?: number;
  className?: string;
  imgClassName?: string;
  autoSize?: boolean;
  showControls?: boolean;
  showDots?: boolean;
  activeIndex?: number;
  onActiveIndexChange?: (index: number) => void;
  children?: React.ReactNode;
}

export default function ClassCoverSlideshow({
  images,
  alt,
  intervalMs = 15000,
  className = '',
  imgClassName = 'object-cover',
  autoSize = false,
  showControls = false,
  showDots = false,
  activeIndex,
  onActiveIndexChange,
  children,
}: ClassCoverSlideshowProps) {
  const [internalIndex, setInternalIndex] = useState(0);
  const [resetTick, setResetTick] = useState(0);

  const count = images.length;
  const isControlled = typeof activeIndex === 'number';
  const rawIndex = isControlled ? activeIndex : internalIndex;
  const currentIndex = count > 0 ? rawIndex % count : 0;

  const setIndex = (next: number) => {
    const normalized = count > 0 ? ((next % count) + count) % count : 0;
    if (!isControlled) {
      setInternalIndex(normalized);
    }
    onActiveIndexChange?.(normalized);
    setResetTick((t) => t + 1);
  };

  useEffect(() => {
    if (count > 0 && rawIndex >= count) {
      if (!isControlled) {
        setInternalIndex(0);
      }
      onActiveIndexChange?.(0);
    }
  }, [count, rawIndex, isControlled, onActiveIndexChange]);

  useEffect(() => {
    if (count <= 1) return;

    const timer = window.setInterval(() => {
      if (isControlled && onActiveIndexChange) {
        onActiveIndexChange((currentIndex + 1) % count);
      } else {
        setInternalIndex((prev) => (prev + 1) % count);
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [count, intervalMs, resetTick, isControlled, currentIndex, onActiveIndexChange]);

  if (count === 0) return null;

  return (
    <div className={`relative overflow-hidden ${className}`}>
      {images.map((url, idx) => {
        const isActive = idx === currentIndex;
        const layoutClass = autoSize
          ? isActive
            ? 'block relative w-auto h-auto max-w-full max-h-[75vh] mx-auto'
            : 'absolute inset-0 w-full h-full object-contain pointer-events-none'
          : `absolute inset-0 w-full h-full ${imgClassName} ${!isActive ? 'pointer-events-none' : ''}`;

        return (
          <img
            key={`${url}-${idx}`}
            src={url}
            alt={isActive ? alt : ''}
            aria-hidden={!isActive}
            className={`transition-opacity duration-1000 ease-in-out ${layoutClass} ${
              isActive ? 'opacity-100' : 'opacity-0'
            }`}
            loading={idx === 0 ? 'eager' : 'lazy'}
            referrerPolicy="no-referrer"
          />
        );
      })}

      {children}

      {showControls && count > 1 && (
        <div className="absolute bottom-4 left-4 z-10 flex items-center gap-2 bg-black/45 backdrop-blur-sm text-white px-2.5 py-1.5 rounded-lg">
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIndex(currentIndex - 1);
            }}
            className="p-1 hover:bg-white/20 rounded transition-colors"
            aria-label="Previous cover photo"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1.5 px-1">
            {images.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIndex(idx);
                }}
                aria-label={`Show cover photo ${idx + 1} of ${count}`}
                className={`h-2 rounded-full transition-all duration-300 ${
                  idx === currentIndex ? 'w-5 bg-white' : 'w-2 bg-white/50 hover:bg-white/80'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIndex(currentIndex + 1);
            }}
            className="p-1 hover:bg-white/20 rounded transition-colors"
            aria-label="Next cover photo"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <span className="text-xs font-medium tabular-nums pl-1 pr-0.5 text-white/90">
            {currentIndex + 1}/{count}
          </span>
        </div>
      )}

      {!showControls && showDots && count > 1 && (
        <div className="absolute top-3 right-3 z-10 flex items-center gap-1 bg-black/35 backdrop-blur-sm px-2 py-1 rounded-full">
          {images.map((_, idx) => (
            <span
              key={idx}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                idx === currentIndex ? 'w-3.5 bg-white' : 'w-1.5 bg-white/50'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
