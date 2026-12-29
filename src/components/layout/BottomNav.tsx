import { Link, useRouterState } from "@tanstack/react-router";

import { isNavActive, navItems } from "@/components/layout/AppHeader";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function BottomNav() {
  const { t } = useI18n();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <nav
      className="border-border bg-background fixed inset-x-0 bottom-0 z-40 border-t md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      aria-label={t("mainMenu")}
    >
      <ul className="grid h-16 grid-cols-4">
        {navItems.map((item) => {
          const active = isNavActive(item.to, pathname);
          const Icon = item.icon;
          return (
            <li key={item.to}>
              <Link
                to={item.to}
                activeOptions={{ exact: item.to === "/" }}
                className={cn(
                  "flex h-full flex-col items-center justify-center gap-1 text-xs focus-visible:-outline-offset-2",
                  active ? "text-primary font-bold" : "text-muted-foreground font-medium",
                )}
              >
                <Icon className="size-[22px]" strokeWidth={active ? 2.25 : 1.75} aria-hidden />
                {t(item.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
