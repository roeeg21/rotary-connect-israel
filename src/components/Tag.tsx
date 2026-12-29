export function Tag({ children }: { children: React.ReactNode }) {
  return (
    <span className="bg-secondary text-secondary-foreground inline-flex items-center rounded-sm px-2.5 py-1 text-[13px]">
      {children}
    </span>
  );
}
