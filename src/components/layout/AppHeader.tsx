import { Link, useRouterState } from "@tanstack/react-router";
import { Bookmark, Compass, Search, User } from "lucide-react";

import { Logo } from "@/components/brand/RotaryMark";
import { PersonAvatar } from "@/components/PersonAvatar";
import { QuickSearch } from "@/components/QuickSearch";
import { useAppState } from "@/lib/app-state";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export const navItems = [
  { to: "/", key: "navSearch", icon: Search },
  { to: "/network", key: "navNetwork", icon: Compass },
  { to: "/saved", key: "navSaved", icon: Bookmark },
  { to: "/me", key: "navMe", icon: User },
] as const;

/** Search lives on both the home page and the results page. */
export function isNavActive(to: string, pathname: string) {
  return to === "/" ? pathname === "/" || pathname.startsWith("/search") : pathname.startsWith(to);
}

function LanguageButton() {
  const { lang, toggleLang, t } = useI18n();
  const next = lang === "he" ? "en" : "he";
  return (
    <button
      type="button"
      onClick={toggleLang}
      lang={next}
      aria-label={t("switchLanguage")}
      className="btn-icon text-sm font-semibold"
    >
      {next === "en" ? "EN" : "עב"}
    </button>
  );
}

export function AppHeader() {
  const { t } = useI18n();
  const { account } = useAppState();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <header className="border-border bg-background sticky top-0 z-40 border-b">
      <div className="container-app flex h-16 items-center lg:h-20 justify-between gap-4">
        <Link to="/" className="flex min-h-11 items-center" aria-label="Rotary Connect Israel">
          <Logo />
        </Link>

        <nav className="hidden items-center gap-1 md:flex" aria-label={t("mainMenu")}>
          {navItems.map((item) => {
            const active = isNavActive(item.to, pathname);
            return (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={{ exact: item.to === "/" }}
                className={cn(
                  "flex min-h-11 items-center rounded-md px-4 text-[15px] font-semibold transition-colors duration-150",
                  active
                    ? "bg-secondary text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(item.key)}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-1">
          <QuickSearch className={cn("hidden", !isNavActive("/", pathname) && "lg:inline-flex")} />
          <LanguageButton />
          {account ? (
            <Link
              to="/me"
              className="inline-flex size-11 items-center justify-center rounded-full"
              aria-label={t("myProfile")}
            >
              <PersonAvatar
                name={`${account.firstName} ${account.lastName}`.trim() || account.email}
                photo={account.photo}
                size="sm"
              />
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className="text-foreground hover:bg-secondary inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold"
              >
                {t("signIn")}
              </Link>
              <Link to="/register-form" className="btn btn-primary hidden sm:inline-flex">
                {t("join")}
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
