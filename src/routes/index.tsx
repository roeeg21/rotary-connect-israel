import { createFileRoute, Link } from "@tanstack/react-router";
import { X } from "lucide-react";
import type { ReactNode } from "react";

import { MemberCard } from "@/components/MemberCard";
import { PersonList } from "@/components/PersonRow";
import { SearchField } from "@/components/SearchField";
import { members, memberById, type Member } from "@/data/members";
import { useAppState } from "@/lib/app-state";
import { useI18n } from "@/lib/i18n";
import { countBy } from "@/lib/network-counts";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Rotary Connect Israel — הקשרים של רוטרי, בחיפוש אחד" },
      {
        name: "description",
        content:
          "חיפוש חברי רוטרי ישראל לפי מקצוע, חברה, תחום מומחיות, מועדון או עיר. רשת מקצועית פרטית ומאומתת.",
      },
      { property: "og:title", content: "Rotary Connect Israel" },
      {
        property: "og:description",
        content: "Search the Rotary Israel network by profession, company, expertise or club.",
      },
    ],
  }),
  component: Home,
});

const SUGGESTIONS: { he: string; en: string }[] = [
  { he: "עורך דין", en: "Lawyer" },
  { he: "בריאות", en: "Healthcare" },
  { he: "טכנולוגיה", en: "Technology" },
  { he: "השקעות", en: "Investments" },
  { he: "סייבר", en: "Cybersecurity" },
];

const industries = countBy((m) => [m.industry]).slice(0, 8);
const newest = members.filter((m) => m.isNew).slice(0, 6);

function Block({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="flex min-h-11 items-center justify-between gap-4">
        <h2 className="text-lg">{title}</h2>
        {action}
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Home() {
  const { t, lang } = useI18n();
  const { recentSearches, recentlyViewed, clearRecentSearches, isGuest } = useAppState();
  const viewed = recentlyViewed
    .map(memberById)
    .filter((m): m is Member => !!m)
    .slice(0, 3);

  return (
    <>
      <section className="bg-primary text-primary-foreground">
        <div className="container-app py-10 sm:py-16">
          <h1 className="max-w-2xl text-[1.75rem] leading-tight sm:text-4xl">
            {t("homeQuestion")}
          </h1>
          <p className="mt-3 max-w-xl text-base">{t("homeIntro")}</p>
          <div className="mt-7 max-w-3xl">
            <SearchField />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 text-sm">
            <span>{t("try")}:</span>
            {SUGGESTIONS.map((s) => (
              <Link
                key={s.en}
                to="/search"
                search={{ q: s[lang] }}
                className="focus-visible:outline-primary-foreground inline-flex min-h-11 items-center font-semibold underline decoration-white/50 underline-offset-4 hover:decoration-white"
              >
                {s[lang]}
              </Link>
            ))}
          </div>
        </div>
      </section>

      <div className="container-app grid gap-10 py-8 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-14 lg:py-12">
        <div className="min-w-0 space-y-10">
          {isGuest && (
            <section className="border-gold flex flex-col gap-4 border-s-4 ps-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base">{t("guestTitle")}</h2>
                <p className="text-muted-foreground mt-0.5 text-sm">{t("guestOneSearch")}</p>
              </div>
              <Link
                to="/register-form"
                className="btn btn-primary shrink-0 self-start sm:self-auto"
              >
                {t("createAccount")}
              </Link>
            </section>
          )}

          {viewed.length > 0 && (
            <Block title={t("recentlyViewed")}>
              <PersonList>
                {viewed.map((m) => (
                  <MemberCard key={m.id} member={m} />
                ))}
              </PersonList>
            </Block>
          )}

          <Block title={t("newToNetwork")}>
            {newest.length > 0 ? (
              <PersonList>
                {newest.map((m) => (
                  <MemberCard key={m.id} member={m} />
                ))}
              </PersonList>
            ) : (
              <div className="sheet-surface p-5">
                <p className="font-semibold">{t("networkEmpty")}</p>
                <p className="text-muted-foreground mt-1 text-sm">{t("networkEmptyHint")}</p>
              </div>
            )}
          </Block>
        </div>

        <aside className="space-y-10">
          {recentSearches.length > 0 && (
            <Block
              title={t("recentSearches")}
              action={
                <button
                  type="button"
                  onClick={clearRecentSearches}
                  aria-label={t("clearRecent")}
                  className="btn-icon -me-3"
                >
                  <X className="size-5" strokeWidth={1.75} aria-hidden />
                </button>
              }
            >
              <ul>
                {recentSearches.slice(0, 5).map((q) => (
                  <li key={q}>
                    <Link to="/search" search={{ q }} className="text-link text-sm">
                      <bdi>{q}</bdi>
                    </Link>
                  </li>
                ))}
              </ul>
            </Block>
          )}

          {industries.length > 0 && (
            <Block title={t("browseIndustries")}>
              <ul className="divide-border border-border divide-y border-y">
                {industries.map((item) => (
                  <li key={item.en}>
                    <Link
                      to="/search"
                      search={{ q: item[lang] }}
                      className="hover:text-primary flex min-h-11 items-center justify-between gap-4 text-sm font-medium"
                    >
                      {item[lang]}
                      <span className="text-muted-foreground tabular-nums">{item.count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Link to="/network" className="text-link mt-2 text-sm">
                {t("allCategories")}
              </Link>
            </Block>
          )}
        </aside>
      </div>
    </>
  );
}
