import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useMemo, useState } from "react";

import { PeopleWheel, type WheelPerson } from "@/components/brand/PeopleWheel";
import { Shapes } from "@/components/brand/Shapes";
import { PersonAvatar } from "@/components/PersonAvatar";
import { PersonBadge } from "@/components/PersonRow";
import { SearchField } from "@/components/SearchField";
import { useInstantMatches } from "@/components/SearchSuggestions";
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
  { he: "רופא", en: "Doctor" },
  { he: "אדריכל", en: "Architect" },
  { he: "השקעות", en: "Investments" },
  { he: "סייבר", en: "Cybersecurity" },
];

const industries = countBy((m) => [m.industry]).slice(0, 8);
const newest = members.filter((m) => m.isNew).slice(0, 6);

function Home() {
  const { t, lang } = useI18n();
  const { recentlyViewed, isGuest } = useAppState();
  const [typed, setTyped] = useState("");
  const [hinted, setHinted] = useState("");
  const matches = useInstantMatches(hinted || typed);
  const people = useMemo<WheelPerson[]>(
    () =>
      matches.map((r) => ({
        id: r.id,
        // Relatives open the profile of the member they belong to
        profileId: r.type === "family" ? (r.primaryMemberId ?? r.id) : r.id,
        name: r.name,
        role: r.jobTitle ?? r.profession,
        city: r.location,
      })),
    [matches],
  );
  const viewed = recentlyViewed
    .map(memberById)
    .filter((m): m is Member => !!m)
    .slice(0, 3);

  return (
    <>
      <section className="bg-primary text-primary-foreground relative">
        <Shapes />
        <div className="container-app relative pt-10 sm:pt-14 lg:grid lg:grid-cols-[minmax(0,1fr)_min(36rem,46vw)] lg:items-center lg:gap-12 lg:py-14">
          {/* Above the wheel, so the suggestions list can cover it */}
          <div className="relative z-10">
            <h1 className="display">{t("homeQuestion")}</h1>
            <p className="mt-4 max-w-lg text-lg">{t("homeIntro")}</p>
            <div className="mt-8 max-w-2xl">
              <SearchField onQueryChange={setTyped} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-5">
              <span>{t("try")}:</span>
              {SUGGESTIONS.map((s) => (
                <Link
                  key={s.en}
                  to="/search"
                  search={{ q: s[lang] }}
                  onMouseEnter={() => setHinted(s[lang])}
                  onMouseLeave={() => setHinted("")}
                  onFocus={() => setHinted(s[lang])}
                  onBlur={() => setHinted("")}
                  className="inline-flex min-h-11 items-center font-semibold underline decoration-white/40 underline-offset-4 transition-colors duration-150 hover:decoration-white focus-visible:outline-white"
                >
                  {s[lang]}
                </Link>
              ))}
            </div>
          </div>

          {/* Phone: the top half of a large wheel. Wide screens: the whole wheel. */}
          <div className="relative -mx-5 mt-6 h-[21.5rem] overflow-hidden sm:-mx-8 sm:h-[25.5rem] lg:mx-0 lg:mt-0 lg:h-auto lg:overflow-visible">
            <PeopleWheel
              matches={people}
              matchCount={matches.length}
              hideMatches={isGuest}
              className="absolute top-2 left-1/2 w-[34rem] -translate-x-1/2 sm:w-[42rem] lg:relative lg:top-0 lg:left-0 lg:w-full lg:translate-x-0"
              detailsClassName="top-[37.5%] sm:top-[36%] lg:top-1/2"
            />
          </div>
        </div>
      </section>

      {isGuest && (
        <section className="bg-sky text-sky-foreground">
          <div className="container-app flex flex-col gap-4 py-7 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-2xl">{t("guestTitle")}</h2>
              <p className="mt-1">{t("guestOneSearch")}</p>
            </div>
            <Link
              to="/register-form"
              className="btn btn-primary min-h-12 shrink-0 self-start px-7 sm:self-auto"
            >
              {t("createAccount")}
            </Link>
          </div>
        </section>
      )}

      <div className="container-app space-y-20 pt-16 lg:space-y-28 lg:pt-24">
        {viewed.length > 0 && <Badges title={t("recentlyViewed")} people={viewed} />}

        {industries.length > 0 && <Industries />}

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

/** Like the causes on rotary.org: a list, with a ringed circle showing the one you point at. */
function Industries() {
  const { t, lang } = useI18n();
  const [current, setCurrent] = useState(0);
  const shown = industries[current] ?? industries[0];

  return (
    <section className="lg:grid lg:grid-cols-[20rem_minmax(0,1fr)] lg:gap-20">
      <div>
        <h2 className="text-3xl sm:text-4xl">{t("browseIndustries")}</h2>
        <p className="text-muted-foreground mt-3 text-lg">{t("browseIntro")}</p>
        {shown && (
          <div
            className="relative mt-8 hidden size-72 items-center justify-center lg:flex"
            aria-hidden
          >
            <svg className="text-gold absolute inset-0" viewBox="0 0 100 100">
              <circle
                cx="50"
                cy="50"
                r="49"
                fill="none"
                stroke="currentColor"
                strokeWidth="0.9"
                strokeDasharray="1.8 1.624"
              />
            </svg>
            <div className="bg-primary text-primary-foreground flex size-64 flex-col items-center justify-center gap-4 rounded-full p-8 text-center">
              <span className="flex -space-x-2">
                {shown.people.slice(0, 3).map((m) => (
                  <PersonAvatar
                    key={m.id}
                    name={m.name[lang]}
                    photo={m.photo}
                    className="text-primary ring-primary bg-white ring-4"
                  />
                ))}
              </span>
              <span className="font-heading text-xl leading-tight font-semibold">
                {shown[lang]}
                <span className="mt-1 block text-base font-normal">
                  {shown.count === 1 ? t("personCount") : `${shown.count} ${t("peopleCount")}`}
                </span>
              </span>
            </div>
          </div>
        )}
      </div>
      <div className="mt-6 lg:mt-0">
        <ul className="border-border border-t">
          {industries.map((item, i) => (
            <li key={item.en} className="border-border border-b">
              <Link
                to="/search"
                search={{ q: item[lang] }}
                onMouseEnter={() => setCurrent(i)}
                onFocus={() => setCurrent(i)}
                className="group hover:text-primary flex min-h-16 items-center gap-4 py-3 transition-colors duration-150 focus-visible:-outline-offset-2"
              >
                <span className="font-heading flex-1 text-xl font-semibold sm:text-2xl">
                  {item[lang]}
                </span>
                <span className="text-muted-foreground tabular-nums">{item.count}</span>
                <ArrowRight
                  className="text-primary size-5 transition-transform duration-150 ease-out group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1"
                  aria-hidden
                />
              </Link>
            </li>
          ))}
        </ul>
        <Link to="/network" className="btn btn-primary mt-8 min-h-12 px-7">
          {t("allCategories")}
        </Link>
      </div>
    </section>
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
