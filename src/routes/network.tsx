import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";

import { members, type Bi } from "@/data/members";
import { useI18n } from "@/lib/i18n";
import { countBy } from "@/lib/network-counts";

export const Route = createFileRoute("/network")({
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

const LIMIT = 8;
const GROUPS = [
  { key: "industries", items: countBy((m) => [m.industry]) },
  { key: "expertise", items: countBy((m) => m.expertise) },
  { key: "professions", items: countBy((m) => [m.profession]) },
  { key: "locations", items: countBy((m) => [m.city]) },
];

function CategoryList({ title, items }: { title: string; items: (Bi & { count: number })[] }) {
  const { lang, t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? items : items.slice(0, LIMIT);

  return (
    <section>
      <h2 className="text-lg">{title}</h2>
      <ul className="divide-border border-border mt-3 divide-y border-y">
        {shown.map((item) => (
          <li key={item.en}>
            <Link
              to="/search"
              search={{ q: item[lang] }}
              className="hover:text-primary flex min-h-11 items-center justify-between gap-4 py-2 text-sm font-medium"
            >
              {item[lang]}
              <span className="text-muted-foreground tabular-nums">{item.count}</span>
            </Link>
          </li>
        ))}
      </ul>
      {items.length > LIMIT && (
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          className="text-link mt-1 text-sm"
        >
          {expanded ? t("showLess") : `${t("showAll")} (${items.length})`}
        </button>
      )}
    </section>
  );
}

function NetworkPage() {
  const { t } = useI18n();

  return (
    <div className="container-app py-8 lg:py-12">
      <h1 className="text-2xl sm:text-3xl">{t("exploreTitle")}</h1>
      {members.length > 0 ? (
        <>
          <p className="text-muted-foreground mt-2">{t("exploreIntro")}</p>
          <div className="mt-8 grid gap-10 md:grid-cols-2 lg:gap-x-14">
            {GROUPS.map((g) => (
              <CategoryList key={g.key} title={t(g.key)} items={g.items} />
            ))}
          </div>
        </>
      ) : (
        <div className="sheet-surface mt-8 max-w-xl p-5">
          <p className="font-semibold">{t("networkEmpty")}</p>
          <p className="text-muted-foreground mt-1 text-sm">{t("networkEmptyHint")}</p>
        </div>
      )}
    </div>
  );
}
