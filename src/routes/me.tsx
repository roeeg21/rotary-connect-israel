import { createFileRoute, Link } from "@tanstack/react-router";
import { LogOut } from "lucide-react";

import { PersonAvatar } from "@/components/PersonAvatar";
import { clubs } from "@/data/clubs";
import { useAppState } from "@/lib/app-state";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/me")({
  head: () => ({
    meta: [
      { title: "הפרופיל שלי | Rotary Connect Israel" },
      { name: "description", content: "ניהול הפרופיל האישי, הפרטיות והחשבון ברוטרי קונקט." },
      { property: "og:title", content: "My Rotary Connect profile" },
      { property: "og:description", content: "Manage your profile, privacy and account." },
    ],
  }),
  component: MePage,
});

function MePage() {
  const { t, lang, toggleLang } = useI18n();
  const { account, signOut, saved } = useAppState();

  if (!account) {
    return (
      <div className="container-app py-8 lg:py-12">
        <h1 className="text-2xl sm:text-3xl">{t("myProfile")}</h1>
        <p className="mt-6 font-semibold">{t("notSignedIn")}</p>
        <p className="text-muted-foreground mt-1 max-w-md text-sm">{t("notSignedInHint")}</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link to="/login" className="btn btn-primary">
            {t("signIn")}
          </Link>
          <Link to="/register-form" className="btn btn-secondary">
            {t("createAccount")}
          </Link>
        </div>
      </div>
    );
  }

  const club = clubs.find((c) => c.id === account.club);
  const fullName = `${account.firstName} ${account.lastName}`.trim() || account.email;

  return (
    <div className="container-app py-8 lg:py-12">
      <div className="max-w-2xl">
        <header className="flex items-center gap-4">
          <PersonAvatar name={fullName} photo={account.photo} size="lg" />
          <div className="min-w-0">
            <h1 className="text-2xl break-words">{fullName}</h1>
            <p className="text-muted-foreground text-sm">{club ? club[lang] : account.club}</p>
          </div>
        </header>

        <dl className="divide-border border-border mt-8 divide-y border-y text-sm">
          <div className="flex min-h-14 items-center justify-between gap-4">
            <dt className="text-muted-foreground">{t("email")}</dt>
            <dd className="min-w-0 font-medium break-all">
              <bdi>{account.email}</bdi>
            </dd>
          </div>
          <div className="flex min-h-14 items-center justify-between gap-4">
            <dt className="text-muted-foreground">{t("savedTitle")}</dt>
            <dd>
              <Link to="/saved" className="text-link min-w-11 justify-end">
                {saved.length}
              </Link>
            </dd>
          </div>
          <div className="flex min-h-14 items-center justify-between gap-4">
            <dt className="text-muted-foreground">{t("language")}</dt>
            <dd>
              <button
                type="button"
                onClick={toggleLang}
                aria-label={t("switchLanguage")}
                className="text-link"
              >
                {lang === "he" ? "English" : "עברית"}
              </button>
            </dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-wrap gap-2">
          <Link to="/register-form" className="btn btn-secondary">
            {t("editProfile")}
          </Link>
          <button type="button" onClick={signOut} className="btn btn-secondary text-destructive">
            <LogOut className="size-4 rtl:-scale-x-100" aria-hidden />
            {t("signOut")}
          </button>
        </div>
      </div>
    </div>
  );
}
