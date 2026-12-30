import { cn } from "@/lib/utils";
import { messageText, type ChatMessage as ChatMessageType } from "@/lib/conversation";

interface ChatMessageProps {
  message: ChatMessageType;
  isRTL: boolean;
}

export function ChatMessage({ message, isRTL }: ChatMessageProps) {
  const isUser = message.role === "user";
  const isSystem = message.role === "system";

  if (isSystem) {
    return (
      <div className="flex justify-center px-4 py-2">
        <div className="max-w-md rounded-lg bg-muted/50 px-4 py-2 text-center text-sm text-muted-foreground">
          {message.content}
        </div>
      </div>
    );
  }

  return (
    <div className={cn("flex w-full px-4 py-2", isUser ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[85%] rounded-lg px-4 py-3 text-[15px] leading-relaxed",
          isUser ? "bg-primary text-primary-foreground" : "bg-card border border-border",
        )}
        dir={isRTL ? "rtl" : "ltr"}
      >
        <span className="sr-only">
          {isUser ? (isRTL ? "אתם:" : "You:") : isRTL ? "רוטרי קונקט:" : "Rotary Connect:"}
        </span>

        {/* Message content with proper text direction */}
        <div className={cn("whitespace-pre-wrap select-text", isRTL ? "text-right" : "text-left")}>
          {messageText(message)}
        </div>

        {/* Timestamp */}
        <div
          className={cn(
            "mt-1.5 text-xs",
            isUser ? "text-primary-foreground/85" : "text-muted-foreground",
          )}
        >
          {new Date(message.timestamp).toLocaleTimeString(isRTL ? "he-IL" : "en-US", {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </div>
      </div>
    </div>
  );
}
