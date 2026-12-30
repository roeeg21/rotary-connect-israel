import { ArrowUp, Camera, Loader2, X } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { cn } from "@/lib/utils";
import { VoiceInput } from "./VoiceInput";

export type ChatInputHandle = { focus: () => void };

type ChatInputProps = {
  ref?: Ref<ChatInputHandle>;
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  disabled?: boolean | undefined;
  isLoading?: boolean | undefined;
  isRTL: boolean;
  /** The question being answered, when it was picked from the list of missing details. */
  question?: string | undefined;
  onClearQuestion: () => void;
  onAddPhoto: () => void;
};

const MAX_LENGTH = 5000;

export function ChatInput({
  ref,
  value,
  onChange,
  onSend,
  disabled,
  isLoading,
  isRTL,
  question,
  onClearQuestion,
  onAddPhoto,
}: ChatInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [isVoiceActive, setIsVoiceActive] = useState(false);
  const focus = () => textareaRef.current?.focus();
  useImperativeHandle(ref, () => ({ focus }), []);

  // On a phone, focusing would open the keyboard over the greeting.
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) focus();
  }, []);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    // An empty box stays one line tall, even when its hint is too long for a narrow phone.
    if (value) textarea.style.height = `${Math.min(textarea.scrollHeight, 160)}px`;
  }, [value]);

  const canSend = !!value.trim() && !disabled && !isLoading && !isVoiceActive;
  const send = () => {
    if (!canSend) return;
    onSend();
    focus();
  };
  const placeholder = isVoiceActive
    ? isRTL
      ? "מקשיבים..."
      : "Listening..."
    : isRTL
      ? "הקלידו תשובה..."
      : "Type an answer...";

  return (
    <div className="border-t border-border bg-card px-4 py-3">
      {question && (
        <div className="mb-1 flex items-center gap-2">
          <p id="chat-question" className="min-w-0 flex-1 text-sm font-medium">
            {question}
          </p>
          <button
            type="button"
            onClick={onClearQuestion}
            className="btn-icon"
            aria-label={isRTL ? "ביטול השאלה" : "Clear question"}
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}
      <div
        className={cn(
          "flex items-end gap-1 rounded-lg border border-input bg-card px-1.5 py-1.5",
          "transition-colors focus-within:border-primary focus-within:ring-1 focus-within:ring-primary",
        )}
      >
        {!isVoiceActive && (
          <button
            type="button"
            onClick={onAddPhoto}
            disabled={disabled}
            className="btn-icon disabled:opacity-50"
            aria-label={isRTL ? "הוספת תמונה" : "Add a photo"}
          >
            <Camera className="size-5" aria-hidden />
          </button>
        )}
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            // Enter also confirms a word in some keyboards, which must not send the message.
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            send();
          }}
          disabled={disabled}
          readOnly={isVoiceActive}
          placeholder={placeholder}
          aria-label={isRTL ? "ההודעה שלך" : "Your message"}
          aria-describedby={question ? "chat-question" : undefined}
          maxLength={MAX_LENGTH}
          rows={1}
          // An empty field would otherwise show the Hebrew placeholder left to right.
          dir={value ? "auto" : isRTL ? "rtl" : "ltr"}
          className={cn(
            "max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2.5 text-[15px] leading-relaxed outline-none",
            "placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60",
            isRTL ? "text-right" : "text-left",
            isVoiceActive && "opacity-60",
          )}
        />
        <VoiceInput
          language={isRTL ? "he" : "en"}
          disabled={disabled || isLoading}
          onActiveChange={setIsVoiceActive}
          onTranscript={(text) => {
            onChange([value.trimEnd(), text.trim()].filter(Boolean).join(" ").slice(0, MAX_LENGTH));
            // The field is read-only until recording has ended.
            requestAnimationFrame(focus);
          }}
        />
        <button
          type="button"
          onClick={send}
          disabled={!canSend}
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground",
            "transition-colors hover:bg-[var(--primary-hover)]",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
            "disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground",
          )}
          aria-label={isRTL ? "שליחה" : "Send"}
        >
          {isLoading ? (
            <Loader2 className="size-5 animate-spin" aria-hidden />
          ) : (
            <ArrowUp className="size-5" aria-hidden />
          )}
        </button>
      </div>
      <p className="mt-2 hidden text-center text-xs text-muted-foreground md:block">
        {isRTL ? "Enter לשליחה, Shift+Enter לשורה חדשה" : "Enter to send, Shift+Enter for new line"}
      </p>
    </div>
  );
}
