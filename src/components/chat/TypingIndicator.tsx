type TypingIndicatorProps = { isRTL: boolean };

export function TypingIndicator({ isRTL }: TypingIndicatorProps) {
  return (
    <div className="flex w-full justify-start px-4 py-2">
      <div className="flex min-h-11 items-center gap-1 rounded-lg border border-border bg-card px-4">
        <span className="sr-only">{isRTL ? "כותבים תשובה" : "Writing a reply"}</span>
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            className="size-2 animate-pulse rounded-full bg-muted-foreground"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </div>
    </div>
  );
}
