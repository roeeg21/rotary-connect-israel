import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { Camera, ImageUp, Trash2, UserRound } from "lucide-react";
import type { PhotoTarget } from "@/lib/photo-shared";
import {
  loadCurrentPhoto,
  openPhoto,
  PhotoError,
  removePhoto,
  uploadPhoto,
} from "@/lib/photo-client";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

const PhotoCropper = lazy(() => import("./PhotoCropper"));
const PhotoCamera = lazy(() => import("./PhotoCamera"));

export type PhotoPickerProps = {
  language: "he" | "en";
  target?: "registration" | "account" | undefined;
  /** Called with the address of the saved photo, or null after it was removed. */
  onChange?: ((photoUrl: string | null) => void) | undefined;
  /** "account" changes the signed-in person's photo right away. */
  target?: PhotoTarget | undefined;
};

const TEXT = {
  he: {
    group: "תמונת פרופיל",
    alt: "תמונת הפרופיל שלך",
    choose: "בחירת תמונה",
    replace: "החלפת התמונה",
    take: "צילום תמונה",
    remove: "הסרה",
    drop: "אפשר גם לגרור תמונה לכאן.",
    dropNow: "אפשר לשחרר את התמונה",
    opening: "פותחים את התמונה…",
    saving: "שומרים את התמונה…",
    removing: "מסירים את התמונה…",
    saved: "התמונה נשמרה.",
    removed: "התמונה הוסרה.",
    progress: "התקדמות ההעלאה",
    retry: "ניסיון נוסף",
    cancel: "ביטול",
  },
  en: {
    group: "Profile photo",
    alt: "Your profile photo",
    choose: "Choose a photo",
    replace: "Replace photo",
    take: "Take a photo",
    remove: "Remove",
    drop: "You can also drag a photo here.",
    dropNow: "Drop the photo",
    opening: "Opening the photo…",
    saving: "Saving the photo…",
    removing: "Removing the photo…",
    saved: "Your photo is saved.",
    removed: "Your photo was removed.",
    progress: "Upload progress",
    retry: "Try again",
    cancel: "Cancel",
  },
};

const ERRORS: Record<"he" | "en", Record<string, string>> = {
  he: {
    photo_unsupported: "אפשר לבחור תמונה מסוג JPEG, PNG או WebP.",
    photo_unreadable: "לא הצלחנו לפתוח את התמונה. כדאי לנסות תמונה אחרת.",
    photo_too_small: "התמונה קטנה מדי. צריך לפחות 200 על 200 פיקסלים.",
    too_large: "התמונה גדולה מדי. כדאי לנסות תמונה אחרת.",
    heic: "הדפדפן הזה לא פותח תמונות HEIC. אפשר לשמור אותה כ-JPEG ולנסות שוב.",
    network: "אין חיבור לשרת. כדאי לבדוק את האינטרנט ולנסות שוב.",
    rate_limited: "היו יותר מדי ניסיונות. כדאי לנסות שוב מאוחר יותר.",
    busy: "יש עומס כרגע. כדאי לנסות שוב בעוד רגע.",
    signed_out: "צריך להתחבר מחדש כדי לשנות את התמונה.",
    camera_denied: "אין אישור להשתמש במצלמה. אפשר לאשר בהגדרות הדפדפן או לבחור תמונה.",
    camera_failed: "לא הצלחנו לפתוח את המצלמה. אפשר לבחור תמונה במקום.",
    server_error: "משהו השתבש. כדאי לנסות שוב.",
  },
  en: {
    photo_unsupported: "Please choose a JPEG, PNG or WebP photo.",
    photo_unreadable: "We could not open this photo. Please try another one.",
    photo_too_small: "This photo is too small. It needs at least 200 by 200 pixels.",
    too_large: "This photo is too large. Please try another one.",
    heic: "This browser cannot open HEIC photos. Save it as a JPEG and try again.",
    network: "We could not reach the server. Check your connection and try again.",
    rate_limited: "Too many attempts. Please try again later.",
    busy: "We are busy right now. Please try again in a moment.",
    signed_out: "Please sign in again to change your photo.",
    camera_denied: "The camera is not allowed. Allow it in your browser, or choose a photo.",
    camera_failed: "We could not open the camera. You can choose a photo instead.",
    server_error: "Something went wrong. Please try again.",
  },
};

type Step =
  | { name: "idle" }
  | { name: "opening" }
  | { name: "camera" }
  | { name: "crop"; picture: HTMLCanvasElement }
  | { name: "uploading"; percent: number }
  | { name: "removing" };
const IDLE: Step = { name: "idle" };

export function PhotoPicker({ language, onChange, target = "registration" }: PhotoPickerProps) {
  const t = TEXT[language];
  const [step, setStep] = useState<Step>(IDLE);
  const [savedUrl, setSavedUrl] = useState<string | null>(null);
  /** The cropped photo while it is being sent, also kept after a failure for another try. */
  const [draft, setDraft] = useState<{ blob: Blob; url: string } | null>(null);
  const [notice, setNotice] = useState<"saved" | "removed" | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const captureRef = useRef<HTMLInputElement>(null);
  const chooseRef = useRef<HTMLButtonElement>(null);
  const upload = useRef<AbortController | null>(null);
  const touched = useRef(false);
  const mounted = useRef(false);
  const returnFocus = useRef(false);

  // On phones the camera app is better than a preview inside the page.
  const isPhone = useMediaQuery("(pointer: coarse)");

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      upload.current?.abort();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadCurrentPhoto(target, controller.signal)
      .then((url) => {
        if (!controller.signal.aborted && !touched.current) setSavedUrl(url);
      })
      // Not knowing the earlier photo does not stop anyone from choosing a new one.
      .catch(() => {});
    return () => controller.abort();
  }, [target]);

  const draftUrl = draft?.url;
  useEffect(() => {
    if (draftUrl) return () => URL.revokeObjectURL(draftUrl);
    return undefined;
  }, [draftUrl]);

  // The buttons were replaced by another step; put the keyboard back where it was.
  useEffect(() => {
    if (step.name === "idle" && returnFocus.current) {
      returnFocus.current = false;
      chooseRef.current?.focus();
    }
  }, [step.name]);

  function begin(next: Step) {
    touched.current = true;
    returnFocus.current = true;
    setNotice(null);
    setErrorCode(null);
    setStep(next);
  }

  function fail(error: unknown) {
    if (!mounted.current) return;
    setErrorCode(error instanceof PhotoError ? error.code : "server_error");
    setStep(IDLE);
  }

  async function open(file: File) {
    begin({ name: "opening" });
    setDraft(null);
    try {
      const picture = await openPhoto(file);
      if (mounted.current) setStep({ name: "crop", picture });
    } catch (error) {
      fail(error);
    }
  }

  async function send(blob: Blob) {
    begin({ name: "uploading", percent: 0 });
    const controller = new AbortController();
    upload.current = controller;
    try {
      const url = await uploadPhoto(blob, target, controller.signal, (percent) =>
        setStep({ name: "uploading", percent }),
      );
      if (!mounted.current) return;
      setSavedUrl(url);
      setDraft(null);
      setNotice("saved");
      setStep(IDLE);
      onChange?.(url);
    } catch (error) {
      if (error instanceof PhotoError && error.code === "aborted") {
        if (!mounted.current) return;
        setDraft(null);
        setStep(IDLE);
      } else {
        fail(error);
      }
    }
  }

  async function remove() {
    begin({ name: "removing" });
    setDraft(null);
    try {
      await removePhoto(target);
      if (!mounted.current) return;
      setSavedUrl(null);
      setNotice("removed");
      setStep(IDLE);
      onChange?.(null);
    } catch (error) {
      fail(error);
    }
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    // Choosing the same file again must count as a change.
    event.currentTarget.value = "";
    if (file) void open(file);
  }

  const idle = step.name === "idle";
  const carriesFile = (event: DragEvent) => event.dataTransfer.types.includes("Files");

  function onDrop(event: DragEvent) {
    if (!carriesFile(event)) return;
    // Also while busy, so the browser never leaves the page to show the file.
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file && idle) void open(file);
  }

  const preview = draft?.url ?? savedUrl;
  const status =
    step.name === "opening"
      ? t.opening
      : step.name === "uploading"
        ? t.saving
        : step.name === "removing"
          ? t.removing
          : notice
            ? t[notice]
            : "";
  const errors = ERRORS[language];

  return (
    <div
      role="group"
      aria-label={t.group}
      onDragOver={(event) => {
        if (!carriesFile(event)) return;
        event.preventDefault();
        if (idle) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
      className={cn(
        "flex w-full flex-col items-center gap-4 rounded-lg border border-dashed p-4 transition-colors",
        dragging ? "border-primary bg-primary-soft" : "border-border-strong",
      )}
    >
      {step.name === "crop" || step.name === "camera" ? (
        <Suspense fallback={<div className="min-h-[280px]" />}>
          {step.name === "crop" ? (
            <PhotoCropper
              language={language}
              picture={step.picture}
              onSave={(blob) => {
                setDraft({ blob, url: URL.createObjectURL(blob) });
                void send(blob);
              }}
              onCancel={() => setStep(IDLE)}
              onError={fail}
            />
          ) : (
            <PhotoCamera
              language={language}
              onTaken={(picture) => setStep({ name: "crop", picture })}
              onCancel={() => setStep(IDLE)}
              onError={fail}
            />
          )}
        </Suspense>
      ) : (
        <>
          <span className="bg-secondary text-muted-foreground inline-flex size-32 shrink-0 items-center justify-center overflow-hidden rounded-full">
            {preview ? (
              <img
                src={preview}
                alt={t.alt}
                className="h-full w-full object-cover"
                onError={() => {
                  if (!draft) setSavedUrl(null);
                }}
              />
            ) : (
              <UserRound className="size-14" strokeWidth={1.5} aria-hidden />
            )}
          </span>

          {step.name === "uploading" ? (
            <>
              <progress
                max={100}
                value={step.percent}
                aria-label={t.progress}
                className="accent-primary h-2 w-full max-w-[240px]"
              />
              <button
                type="button"
                // Once everything was sent, the server may already have saved it.
                disabled={step.percent >= 100}
                onClick={() => upload.current?.abort()}
                className="btn btn-secondary"
              >
                {t.cancel}
              </button>
            </>
          ) : (
            <div className="flex flex-wrap justify-center gap-3">
              {draft && idle && (
                <button
                  type="button"
                  onClick={() => void send(draft.blob)}
                  className="btn btn-primary"
                >
                  {t.retry}
                </button>
              )}
              <button
                ref={chooseRef}
                type="button"
                disabled={!idle}
                onClick={() => fileRef.current?.click()}
                className={cn("btn", preview ? "btn-secondary" : "btn-primary")}
              >
                <ImageUp className="size-4" aria-hidden />
                {savedUrl ? t.replace : t.choose}
              </button>
              <button
                type="button"
                disabled={!idle}
                onClick={() => {
                  // Without camera access in the page (an insecure address), let the system decide.
                  if (isPhone || !navigator.mediaDevices) captureRef.current?.click();
                  else begin({ name: "camera" });
                }}
                className="btn btn-secondary"
              >
                <Camera className="size-4" aria-hidden />
                {t.take}
              </button>
              {savedUrl && (
                <button
                  type="button"
                  disabled={!idle}
                  onClick={() => void remove()}
                  className="btn btn-secondary"
                >
                  <Trash2 className="size-4" aria-hidden />
                  {t.remove}
                </button>
              )}
            </div>
          )}
          {!isPhone && idle && (
            <p className="text-muted-foreground text-sm">{dragging ? t.dropNow : t.drop}</p>
          )}
        </>
      )}

      {/* Always present, so screen readers notice when the text changes. */}
      <p role="status" className={cn("text-muted-foreground text-sm", !status && "sr-only")}>
        {status}
      </p>
      <p
        role="alert"
        className={cn(
          "text-destructive text-center text-sm font-semibold",
          !errorCode && "sr-only",
        )}
      >
        {errorCode && (errors[errorCode] ?? errors["server_error"])}
      </p>

      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        onChange={onFile}
        className="hidden"
        aria-label={t.choose}
      />
      <input
        ref={captureRef}
        type="file"
        accept="image/*"
        capture="user"
        onChange={onFile}
        className="hidden"
        aria-label={t.take}
      />
    </div>
  );
}
