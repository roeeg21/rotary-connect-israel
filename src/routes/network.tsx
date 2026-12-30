import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { PersonAvatar } from "@/components/PersonAvatar";
import { SlidingTabs } from "@/components/SlidingTabs";
import { members } from "@/data/members";
import { useI18n } from "@/lib/i18n";
import { countBy } from "@/lib/network-counts";
import { getNetworkGroups } from "@/lib/search.functions";

export const Route = createFileRoute("/network")({
  // Signed-in visitors also see registered people; everyone else gets the groups below
  loader: async () => {
    const answer = await getNetworkGroups().catch(() => undefined);
    return { groups: answer?.ok ? answer.data : null };
  },
  head: () => ({
    meta: [
      { title: "גילוי הרשת | Rotary Connect Israel" },
      {
        name: "description",
        content: "עיון בענפים, תחומי מומחיות, מקצועות ואזורים ברשת רוטרי ישראל.",
      },
      { property: "og:title", content: "Explore the Rotary Israel network" },
      {
        property: "og:description",
        content: "Browse industries, expertise, professions and regions across Rotary Israel.",
      },
    ],
  }),
  component: NetworkPage,
});

const LIMIT = 16;
const GROUPS = {
  industries: countBy((m) => [m.industry]),
  professions: countBy((m) => [m.profession]),
  expertise: countBy((m) => m.expertise),
  locations: countBy((m) => [m.city]),
};
type GroupKey = "industries" | "professions" | "expertise" | "locations";
const KEYS: GroupKey[] = ["industries", "professions", "expertise", "locations"];

function NetworkPage() {
  const { t, lang } = useI18n();
  const [group, setGroup] = useState<GroupKey>("industries");
  const [expanded, setExpanded] = useState(false);
  const options = useMemo(() => KEYS.map((key) => ({ value: key, label: t(key) })), [t]);
  const { groups } = Route.useLoaderData();
  const items = (groups ?? GROUPS)[group];
  const shown = expanded ? items : items.slice(0, LIMIT);

  return (
    <div className="container-app pt-10 lg:pt-16">
      <h1 className="page-title">{t("exploreTitle")}</h1>
      {members.length > 0 ? (
        <>
          <p className="text-muted-foreground mt-3 max-w-xl text-lg">{t("exploreIntro")}</p>
          <SlidingTabs
            label={t("browseBy")}
            options={options}
            value={group}
            onChange={(next) => {
              setGroup(next);
              setExpanded(false);
            }}
            className="mt-8"
          />
          <ul className="mt-6 lg:columns-2 lg:gap-16">
            {shown.map((item) => (
              <li key={item.en} className="border-border break-inside-avoid border-b">
                <Link
                  to="/search"
                  search={{ q: item[lang] }}
                  className="hover:text-primary flex min-h-18 items-center gap-4 py-3 transition-colors duration-150 focus-visible:-outline-offset-2"
                >
                  <span className="font-heading min-w-0 flex-1 text-xl font-bold tracking-tight">
                    {item[lang]}
                  </span>
                  <span className="flex -space-x-1.5" aria-hidden>
                    {item.people.slice(0, 3).map((m) => (
                      <PersonAvatar
                        key={m.id}
                        name={m.name[lang]}
                        photo={m.photo}
                        size="xs"
                        className="ring-background ring-2"
                      />
                    ))}
                  </span>
                  <span className="text-muted-foreground w-16 text-end text-sm tabular-nums">
                    {item.count === 1 ? t("personCount") : `${item.count} ${t("peopleCount")}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {items.length > LIMIT && (
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              aria-expanded={expanded}
              className="btn btn-secondary mt-8"
            >
              {expanded ? t("showLess") : `${t("showAll")} (${items.length})`}
            </button>
          )}
        </>
      ) : (
        <>
          <p className="mt-6 text-lg font-semibold">{t("networkEmpty")}</p>
          <p className="text-muted-foreground mt-1">{t("networkEmptyHint")}</p>
        </>
      )}
    </div>
  );
}
