import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { RotateCw } from "lucide-react";
import { cropToJpeg, drawCrop, turnClockwise } from "@/lib/photo-client";
import { fitCrop, maxZoom, moveCrop, startCrop, turnCrop, type Crop } from "@/lib/photo-crop";

const TEXT = {
  he: {
    frame: "מיקום התמונה במסגרת",
    help: "אפשר לגרור את התמונה. במקלדת: חצים להזזה, פלוס ומינוס לשינוי הגודל.",
    zoom: "גודל",
    rotate: "סיבוב",
    rotateLabel: "סיבוב התמונה ברבע סיבוב",
    save: "שמירת התמונה",
    cancel: "ביטול",
  },
  en: {
    frame: "Photo position in the frame",
    help: "Drag the photo to move it. On a keyboard: arrows move, plus and minus resize.",
    zoom: "Size",
    rotate: "Rotate",
    rotateLabel: "Rotate the photo a quarter turn",
    save: "Save photo",
    cancel: "Cancel",
  },
};

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export default function PhotoCropper({
  language,
  picture: original,
  onSave,
  onCancel,
  onError,
}: {
  language: "he" | "en";
  picture: HTMLCanvasElement;
  onSave: (photo: Blob) => void;
  onCancel: () => void;
  onError: (error: unknown) => void;
}) {
  const t = TEXT[language];
  const helpId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [{ picture, crop }, setView] = useState(() => ({
    picture: original,
    crop: startCrop(original),
  }));
  const [saving, setSaving] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  const change = (next: (crop: Crop, picture: HTMLCanvasElement) => Crop) =>
    setView((view) => ({ ...view, crop: next(view.crop, view.picture) }));

  useEffect(() => {
    if (canvasRef.current) drawCrop(canvasRef.current, picture, crop);
  }, [picture, crop]);

  // The person just chose a photo; the next step is placing it.
  useEffect(() => canvasRef.current?.focus(), []);

  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  function onPointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const side = event.currentTarget.clientWidth || 1;
    // With two fingers each one carries half of the movement.
    const share = 1 / (side * pointers.current.size);
    const spreadBefore = spread();
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const stretch = spreadBefore ? spread() / spreadBefore : 1;
    const right = (event.clientX - before.x) * share;
    const down = (event.clientY - before.y) * share;
    change((current, on) =>
      moveCrop(on, fitCrop(on, { ...current, zoom: current.zoom * stretch }), right, down),
    );
  }

  const onPointerEnd = (event: PointerEvent) => pointers.current.delete(event.pointerId);

  function onKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const arrow = ARROWS[event.key];
    const step = event.shiftKey ? 0.15 : 0.04;
    if (arrow) {
      change((current, on) => moveCrop(on, current, arrow[0] * step, arrow[1] * step));
    } else if (event.key === "+" || event.key === "=") {
      change((current, on) => fitCrop(on, { ...current, zoom: current.zoom + 0.1 }));
    } else if (event.key === "-" || event.key === "_") {
      change((current, on) => fitCrop(on, { ...current, zoom: current.zoom - 0.1 }));
    } else {
      return;
    }
    event.preventDefault();
  }

  function rotate() {
    try {
      const turned = turnClockwise(picture);
      setView({ picture: turned, crop: fitCrop(turned, turnCrop(picture, crop)) });
    } catch (error) {
      onError(error);
    }
  }

  async function save() {
    setSaving(true);
    try {
      onSave(await cropToJpeg(picture, crop));
    } catch (error) {
      onError(error);
    }
  }

  const largest = maxZoom(picture);

  return (
    <div className="flex w-full flex-col items-center gap-4">
      <canvas
        ref={canvasRef}
        width={560}
        height={560}
        tabIndex={0}
        role="application"
        aria-label={t.frame}
        aria-describedby={helpId}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onKeyDown={onKeyDown}
        className="border-border aspect-square w-full max-w-[280px] cursor-grab touch-none rounded-full border select-none active:cursor-grabbing"
      />
      <p id={helpId} className="text-muted-foreground max-w-sm text-center text-sm">
        {t.help}
      </p>
      <div className="flex w-full max-w-sm items-center gap-3">
        <label className="flex min-w-0 flex-1 items-center gap-3">
          <span className="field-label shrink-0">{t.zoom}</span>
          <input
            type="range"
            min={1}
            max={largest}
            step={0.01}
            value={crop.zoom}
            disabled={largest <= 1}
            aria-valuetext={`${Math.round(crop.zoom * 100)}%`}
            onChange={(event) => {
              const zoom = event.currentTarget.valueAsNumber;
              change((current, on) => fitCrop(on, { ...current, zoom }));
            }}
            className="accent-primary h-11 min-w-0 flex-1 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          />
        </label>
        <button
          type="button"
          onClick={rotate}
          aria-label={t.rotateLabel}
          className="btn btn-secondary shrink-0 px-4"
        >
          <RotateCw className="size-4" aria-hidden />
          {t.rotate}
        </button>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" onClick={save} disabled={saving} className="btn btn-primary">
          {t.save}
        </button>
        <button type="button" onClick={onCancel} className="btn btn-secondary">
          {t.cancel}
        </button>
      </div>
    </div>
  );
}
