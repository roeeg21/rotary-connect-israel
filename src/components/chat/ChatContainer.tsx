import { useEffect, useRef, type ReactNode } from "react";
import type { ChatMessage as ChatMessageType, QuickReply } from "@/lib/conversation";
import { cn } from "@/lib/utils";
import { ChatMessage } from "./ChatMessage";
import { QuickReplies } from "./QuickReplies";
import { TypingIndicator } from "./TypingIndicator";

type ChatContainerProps = {
  messages: ChatMessageType[];
  quickReplies: QuickReply[];
  onQuickReplySelect: (reply: QuickReply) => void;
  isLoading: boolean;
  isRTL: boolean;
  /** Shown after the last message, for example the summary. */
  children?: ReactNode;
  /** Errors and the message field, always in view below the messages. */
  footer: ReactNode;
  className?: string | undefined;
};

export function ChatContainer({
  messages,
  quickReplies,
  onQuickReplySelect,
  isLoading,
  isRTL,
  children,
  footer,
  className,
}: ChatContainerProps) {
  const lastMessageRef = useRef<HTMLDivElement>(null);

  // Messages only ever arrive in answer to the person, so the newest one is what they wait for.
  useEffect(() => {
    const isCalm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    lastMessageRef.current?.scrollIntoView({ behavior: isCalm ? "auto" : "smooth" });
  }, [messages, isLoading]);

  return (
    <div className={cn("flex h-full flex-col bg-background", className)}>
      {/* Positioned, so visually hidden text inside cannot stretch and scroll the whole page. */}
      <div className="relative min-h-0 flex-1 overflow-y-auto py-4">
        <div
          role="log"
          aria-live="polite"
          aria-label={isRTL ? "שיחת ההרשמה" : "Registration chat"}
          tabIndex={0}
        >
          {messages.map((message, index) => (
            <div key={message.id} ref={index === messages.length - 1 ? lastMessageRef : undefined}>
              <ChatMessage message={message} isRTL={isRTL} />
            </div>
          ))}
          {isLoading && <TypingIndicator isRTL={isRTL} />}
        </div>
        {!isLoading && quickReplies.length > 0 && (
          <QuickReplies replies={quickReplies} onSelect={onQuickReplySelect} isRTL={isRTL} />
        )}
        {!isLoading && children}
      </div>
      <div className="shrink-0">{footer}</div>
    </div>
  );
}
