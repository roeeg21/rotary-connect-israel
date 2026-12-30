import { useState } from "react";
import { DetailsList } from "./DetailsList";

type ReviewCardProps = React.ComponentProps<typeof DetailsList> & {
  onConfirm: () => void;
  onAddPhoto: () => void;
  hasPhoto: boolean;
};

/** The summary people check, correct and confirm. */
export function ReviewCard({ onConfirm, onAddPhoto, hasPhoto, ...list }: ReviewCardProps) {
  const he = list.state.language === "he";
  const [isPhotoDeclined, setIsPhotoDeclined] = useState(false);
  return (
    <section
      className="sheet-surface mx-4 my-2 p-5"
      aria-label={he ? "סיכום הפרטים" : "Summary of your details"}
    >
      <DetailsList {...list} />
      {!isPhotoDeclined && (
        <div className="mt-5 flex flex-wrap items-center gap-x-4 border-t border-border pt-3">
          <p className="me-auto text-sm">
            {hasPhoto
              ? he
                ? "התמונה נשמרה."
                : "Your photo is saved."
              : he
                ? "רוצים להוסיף תמונה? היא עוזרת לזהות אתכם."
                : "Would you like to add a photo? It helps people recognize you."}
          </p>
          <button type="button" onClick={onAddPhoto} className="text-link text-sm">
            {hasPhoto ? (he ? "החלפת התמונה" : "Change photo") : he ? "הוספת תמונה" : "Add a photo"}
          </button>
          {!hasPhoto && (
            <button
              type="button"
              onClick={() => setIsPhotoDeclined(true)}
              className="text-link text-sm text-muted-foreground"
            >
              {he ? "לא עכשיו" : "Not now"}
            </button>
          )}
        </div>
      )}
      <button
        type="button"
        onClick={onConfirm}
        disabled={list.disabled}
        className="btn btn-primary mt-4 w-full"
      >
        {he ? "הפרטים נכונים, להמשיך" : "The details are right, continue"}
      </button>
    </section>
  );
}
