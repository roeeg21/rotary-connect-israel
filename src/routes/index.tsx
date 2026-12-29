import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";

import { PeopleWheel } from "@/components/brand/PeopleWheel";
import { PersonBadge } from "@/components/PersonRow";
import { SearchField } from "@/components/SearchField";
import { useInstantMatches } from "@/components/SearchSuggestions";
import { members, memberById, type Member } from "@/data/members";
import { useAppState } from "@/lib/app-state";
import { useI18n } from "@/lib/i18n";
import { countBy } from "@/lib/network-counts";
import { useMediaQuery } from "@/lib/use-media-query";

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
  { he: "רופא", en: "Doctor" },
  { he: "אדריכל", en: "Architect" },
  { he: "השקעות", en: "Investments" },
  { he: "סייבר", en: "Cybersecurity" },
];

const industries = countBy((m) => [m.industry]).slice(0, 12);
const newest = members.filter((m) => m.isNew).slice(0, 6);

function Home() {
  const { t, lang, dir } = useI18n();
  const { recentlyViewed, isGuest } = useAppState();
  const [typed, setTyped] = useState("");
  const [hinted, setHinted] = useState("");
  const matches = useInstantMatches(hinted || typed);
  // On a phone the wheel sits below the text, on a wide screen beside it
  const beside = useMediaQuery("(min-width: 1024px)");
  const viewed = recentlyViewed
    .map(memberById)
    .filter((m): m is Member => !!m)
    .slice(0, 3);

  return (
    <>
      <section className="relative overflow-x-clip">
        <div className="container-app relative z-10 pt-10 sm:pt-16 lg:flex lg:min-h-[41rem] lg:items-center lg:py-16">
          <div className="lg:w-[56%]">
            <h1 className="display">{t("homeQuestion")}</h1>
            <p className="mt-5 max-w-lg text-lg">{t("homeIntro")}</p>
            <div className="mt-8 max-w-2xl">
              <SearchField onQueryChange={setTyped} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-5">
              <span className="text-muted-foreground">{t("try")}:</span>
              {SUGGESTIONS.map((s) => (
                <Link
                  key={s.en}
                  to="/search"
                  search={{ q: s[lang] }}
                  onMouseEnter={() => setHinted(s[lang])}
                  onMouseLeave={() => setHinted("")}
                  onFocus={() => setHinted(s[lang])}
                  onBlur={() => setHinted("")}
                  className="text-link"
                >
                  {s[lang]}
                </Link>
              ))}
            </div>
          </div>
        </div>

        {/* Phone: the top of the wheel rises under the search. Desktop: it rolls in from the side. */}
        <div className="pointer-events-none relative mt-8 h-52 overflow-hidden sm:h-72 lg:absolute lg:inset-0 lg:mt-0 lg:h-auto">
          <PeopleWheel
            matches={matches}
            front={beside ? (dir === "rtl" ? 90 : 270) : 0}
            className="absolute start-1/2 top-2 -ms-[17rem] w-[34rem] sm:-ms-[23rem] sm:w-[46rem] lg:start-[58%] lg:top-1/2 lg:ms-0 lg:w-[50rem] lg:-mt-[25rem]"
          />
        </div>
      </section>

      {isGuest && (
        <section className="bg-primary text-primary-foreground">
          <div className="container-app flex flex-col gap-5 py-8 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-2xl">{t("guestTitle")}</h2>
              <p className="mt-1">{t("guestOneSearch")}</p>
            </div>
            <Link
              to="/register-form"
              className="btn btn-gold focus-visible:outline-primary-foreground min-h-12 shrink-0 self-start text-base sm:self-auto"
            >
              {t("createAccount")}
            </Link>
          </div>
        </section>
      )}

      <div className="container-app space-y-20 pt-16 lg:space-y-28 lg:pt-24">
        {viewed.length > 0 && <Badges title={t("recentlyViewed")} people={viewed} />}

        {industries.length > 0 && (
          <section>
            <div className="flex flex-wrap items-baseline justify-between gap-x-6">
              <h2 className="text-3xl">{t("browseIndustries")}</h2>
              <Link to="/network" className="text-link">
                {t("allCategories")}
              </Link>
            </div>
            <ul className="mt-5 flex flex-wrap gap-x-8 gap-y-1 sm:gap-x-12">
              {industries.map((item) => (
                <li key={item.en}>
                  <Link
                    to="/search"
                    search={{ q: item[lang] }}
                    className="font-heading text-primary hover:text-foreground inline-flex min-h-12 items-start gap-1.5 text-2xl font-extrabold tracking-tight transition-colors duration-150 sm:text-4xl sm:leading-relaxed"
                  >
                    {item[lang]}
                    <span className="text-muted-foreground mt-1 text-sm font-semibold tracking-normal tabular-nums">
                      {item.count}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {newest.length > 0 ? (
          <Badges title={t("newToNetwork")} people={newest} />
        ) : (
          <section>
            <h2 className="text-3xl">{t("networkEmpty")}</h2>
            <p className="text-muted-foreground mt-2">{t("networkEmptyHint")}</p>
          </section>
        )}
      </div>
    </>
  );
}

/** Badges in a grid; on a phone they become a row to swipe through. */
function Badges({ title, people }: { title: string; people: Member[] }) {
  return (
    <section>
      <h2 className="text-3xl">{title}</h2>
      <ul className="-mx-5 mt-6 flex snap-x snap-mandatory scroll-px-5 gap-4 overflow-x-auto px-5 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3 lg:gap-6">
        {people.map((m) => (
          <PersonBadge key={m.id} member={m} className="w-[82%] shrink-0 snap-start sm:w-auto" />
        ))}
      </ul>
    </section>
  );
}
