import { Pencil } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { ConversationState } from "@/lib/conversation";
import { listDetails, missingRequired, type DetailItem } from "@/lib/registration-details";
import { PROBLEM_TEXT } from "@/lib/registration-phrases";
import { cn } from "@/lib/utils";

type DetailsListProps = {
  state: ConversationState;
  /** Resolves to an error code, or undefined when the value was saved. */
  onEdit: (path: string, value: string) => Promise<string | undefined>;
  /** Goes to the chat input with this question. */
  onAnswer: (path: string, question: string) => void;
  disabled?: boolean | undefined;
  /** Opens this value for editing right away. */
  initialPath?: string | undefined;
};

/** Everything collected so far. Each value can be changed in place, without the chat. */
export function DetailsList({ state, onEdit, onAnswer, disabled, initialPath }: DetailsListProps) {
  const [editing, setEditing] = useState(initialPath);
  const { language } = state;
  const he = language === "he";
  const missing = missingRequired(state);
  const groups = listDetails(state);
  const listRef = useRef<HTMLDivElement>(null);

  const close = (path: string) => {
    setEditing(undefined);
    // Keyboard users continue from the row they were on.
    requestAnimationFrame(() =>
      listRef.current
        ?.querySelector<HTMLElement>(`[data-edit="${CSS.escape(path)}"]`)
        ?.focus({ preventScroll: true }),
    );
  };

  return (
    <div ref={listRef} className="space-y-5">
      {missing.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold text-destructive">
            {he ? "חסר וחובה" : "Missing and required"}
          </h3>
          <ul className="mt-1 divide-y divide-border">
            {missing.map((question) => (
              <li key={question.key}>
                <button
                  type="button"
                  onClick={() => onAnswer(question.key, question[language])}
                  className="flex min-h-11 w-full items-center rounded-md py-2 text-start text-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {question[language]}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {groups.map((group) => (
        <section key={group.id}>
          <h3 className="text-sm font-semibold text-foreground">{group.title}</h3>
          <ul className="mt-1 divide-y divide-border">
            {group.items.map((item) =>
              editing === item.path ? (
                <li key={item.path}>
                  <DetailEditor
                    item={item}
                    language={language}
                    onSave={(value) => onEdit(item.path, value)}
                    onClose={() => close(item.path)}
                  />
                </li>
              ) : (
                <li key={item.path} className="flex min-h-11 items-center gap-2">
                  <div className="min-w-0 flex-1 py-1.5">
                    <p className="text-xs text-muted-foreground">{item.label}</p>
                    <p
                      dir="auto"
                      className={cn("break-words text-sm", he ? "text-right" : "text-left")}
                    >
                      {item.text}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-edit={item.path}
                    disabled={disabled}
                    onClick={() => setEditing(item.path)}
                    className="btn-icon disabled:opacity-50"
                    aria-label={he ? `עריכת ${item.label}` : `Edit ${item.label}`}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </button>
                </li>
              ),
            )}
          </ul>
        </section>
      ))}
      {!groups.length && (
        <p className="text-sm text-muted-foreground">
          {he
            ? "הפרטים שתמסרו בשיחה יופיעו כאן, ותוכלו לתקן אותם."
            : "Details you share in the chat appear here, where you can correct them."}
        </p>
      )}
    </div>
  );
}

type DetailEditorProps = {
  item: DetailItem;
  language: "he" | "en";
  onSave: (value: string) => Promise<string | undefined>;
  onClose: () => void;
};

const editError = (code: string, language: "he" | "en"): string => {
  const he = language === "he";
  if (Object.hasOwn(PROBLEM_TEXT, code)) {
    return PROBLEM_TEXT[code as keyof typeof PROBLEM_TEXT][language];
  }
  if (code === "conflicting_value") {
    return he ? "הערך לא מתאים לפרטים האחרים." : "This does not fit your other details.";
  }
  if (code === "required") return he ? "זה פרט חובה." : "This detail is required.";
  if (code === "busy") {
    return he ? "רגע, הודעה עדיין נשלחת." : "One moment, a message is still being sent.";
  }
  return he ? "לא הצלחנו לשמור. נסו שוב." : "We could not save this. Please try again.";
};

function DetailEditor({ item, language, onSave, onClose }: DetailEditorProps) {
  const he = language === "he";
  const id = useId();
  const [value, setValue] = useState(item.value);
  const [error, setError] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);
  const fieldRef = useRef<HTMLInputElement & HTMLSelectElement>(null);
  useEffect(() => {
    fieldRef.current?.focus();
  }, []);
  // Brings the buttons, and later the error, into view together with the field.
  useEffect(() => {
    fieldRef.current?.form?.scrollIntoView({ block: "nearest" });
  }, [error]);

  const save = async (next: string) => {
    if (isSaving) return;
    if (next.trim() === item.value) return onClose();
    setIsSaving(true);
    const code = await onSave(next.trim());
    setIsSaving(false);
    if (code) {
      setError(editError(code, language));
      fieldRef.current?.focus();
    } else onClose();
  };

  const common = {
    id,
    ref: fieldRef,
    value,
    className: "field mt-1",
    "aria-invalid": !!error,
    "aria-describedby": error ? `${id}-error` : undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setValue(event.target.value),
  };
  const isLtr = ["email", "tel", "number"].includes(item.input);
  return (
    <form
      className="py-2"
      onSubmit={(event) => {
        event.preventDefault();
        void save(value);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onClose();
      }}
    >
      <label htmlFor={id} className="field-label">
        {item.label}
      </label>
      {item.options ? (
        <select {...common}>
          {item.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          {...common}
          type={item.input === "email" || item.input === "tel" ? item.input : "text"}
          inputMode={item.input === "number" ? "numeric" : undefined}
          dir={isLtr ? "ltr" : "auto"}
          maxLength={2000}
          autoComplete="off"
        />
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-4">
        <button type="submit" disabled={isSaving || !value.trim()} className="btn btn-primary">
          {he ? "שמירה" : "Save"}
        </button>
        <button type="button" onClick={onClose} className="text-link text-sm">
          {he ? "ביטול" : "Cancel"}
        </button>
        {!item.required && item.input !== "boolean" && (
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void save("")}
            className="text-link ms-auto text-sm text-destructive"
          >
            {he ? "מחיקה" : "Remove"}
          </button>
        )}
      </div>
    </form>
  );
}
