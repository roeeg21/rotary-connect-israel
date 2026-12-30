import { ListChecks } from "lucide-react";
import type { RegistrationProgress } from "@/lib/registration-details";

type ProgressIndicatorProps = {
  progress: RegistrationProgress;
  isRTL: boolean;
  /** Opens the list of details where it is not already beside the chat. */
  onOpenDetails?: (() => void) | undefined;
};

export function ProgressIndicator({ progress, isRTL, onOpenDetails }: ProgressIndicatorProps) {
  const { done, total, percent } = progress;
  const label = isRTL
    ? done === total
      ? "כל פרטי החובה נמסרו"
      : `${done} מתוך ${total} פרטי חובה`
    : done === total
      ? "All required details given"
      : `${done} of ${total} required details`;
  return (
    <div className="border-b border-border bg-card px-4">
      <div className="mx-auto flex min-h-12 max-w-5xl items-center gap-4">
        <span className="shrink-0 text-sm font-medium text-foreground">{label}</span>
        <div
          className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-border-strong"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={label}
          aria-label={isRTL ? "התקדמות ההרשמה" : "Registration progress"}
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out motion-reduce:transition-none"
            style={{ width: `${percent}%` }}
          />
        </div>
        {onOpenDetails && (
          <button type="button" onClick={onOpenDetails} className="text-link gap-1.5 text-sm">
            <ListChecks className="size-4" aria-hidden />
            {isRTL ? "הפרטים" : "Details"}
          </button>
        )}
      </div>
    </div>
  );
}
