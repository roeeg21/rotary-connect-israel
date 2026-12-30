import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { PhotoError, toCanvas } from "@/lib/photo-client";

const TEXT = {
  he: {
    preview: "תצוגה מהמצלמה",
    opening: "פותחים את המצלמה. ייתכן שהדפדפן יבקש אישור.",
    take: "צילום",
    cancel: "ביטול",
  },
  en: {
    preview: "Camera preview",
    opening: "Opening the camera. Your browser may ask for permission.",
    take: "Take photo",
    cancel: "Cancel",
  },
};

/** Shown only after the person pressed the camera button. Closing it always turns the camera off. */
export default function PhotoCamera({
  language,
  onTaken,
  onCancel,
  onError,
}: {
  language: "he" | "en";
  onTaken: (picture: HTMLCanvasElement) => void;
  onCancel: () => void;
  onError: (error: unknown) => void;
}) {
  const t = TEXT[language];
  const videoRef = useRef<HTMLVideoElement>(null);
  const takeRef = useRef<HTMLButtonElement>(null);
  const failed = useRef(onError);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    failed.current = onError;
  }, [onError]);

  useEffect(() => {
    let closed = false;
    let stream: MediaStream | undefined;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } },
      })
      .then(async (opened) => {
        stream = opened;
        // Permission can arrive after the person already closed the camera.
        if (closed) return stop();
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = opened;
        await video.play();
      })
      .catch((error: unknown) => {
        if (closed) return;
        stop();
        const denied = error instanceof DOMException && error.name === "NotAllowedError";
        failed.current(new PhotoError(denied ? "camera_denied" : "camera_failed"));
      });
    return () => {
      closed = true;
      stop();
    };
  }, []);

  useEffect(() => {
    if (ready) takeRef.current?.focus();
  }, [ready]);

  function take() {
    const video = videoRef.current;
    if (!video) return;
    try {
      onTaken(toCanvas(video, { width: video.videoWidth, height: video.videoHeight }));
    } catch (error) {
      onError(error);
    }
  }

  return (
    <div className="flex w-full flex-col items-center gap-4">
      {/* Mirrored like a mirror, but the saved photo is the way others see the person. */}
      <video
        ref={videoRef}
        muted
        playsInline
        aria-label={t.preview}
        onLoadedData={() => setReady(true)}
        className="bg-secondary aspect-square w-full max-w-[280px] -scale-x-100 rounded-full object-cover"
      />
      <p role="status" className="text-muted-foreground min-h-5 text-center text-sm">
        {ready ? "" : t.opening}
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <button
          ref={takeRef}
          type="button"
          onClick={take}
          disabled={!ready}
          className="btn btn-primary"
        >
          <Camera className="size-4" aria-hidden />
          {t.take}
        </button>
        <button type="button" onClick={onCancel} className="btn btn-secondary">
          {t.cancel}
        </button>
      </div>
    </div>
  );
}
