import { createFileRoute, Link } from "@tanstack/react-router";

import { MemberCard } from "@/components/MemberCard";
import { PersonList } from "@/components/PersonRow";
import { memberById, type Member } from "@/data/members";
import { useAppState } from "@/lib/app-state";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/saved")({
  head: () => ({
    meta: [
      { title: "אנשי קשר שמורים | Rotary Connect Israel" },
      { name: "description", content: "הרשימה הפרטית שלכם של חברי רוטרי ששמרתם." },
      { property: "og:title", content: "Saved contacts" },
      { property: "og:description", content: "Your private list of saved Rotary members." },
    ],
  }),
  component: SavedPage,
});

function SavedPage() {
  const { t } = useI18n();
  const { saved } = useAppState();
  const list = saved.map(memberById).filter((m): m is Member => !!m);

  return (
    <div className="container-app py-8 lg:py-12">
      <div className="max-w-3xl">
        <h1 className="text-2xl sm:text-3xl">{t("savedTitle")}</h1>
        {list.length > 0 ? (
          <div className="mt-6">
            <PersonList>
              {list.map((m) => (
                <MemberCard key={m.id} member={m} />
              ))}
            </PersonList>
          </div>
        ) : (
          <div className="mt-6">
            <p className="font-semibold">{t("savedEmpty")}</p>
            <p className="text-muted-foreground mt-1 text-sm">{t("savedEmptyHint")}</p>
            <Link to="/" className="btn btn-primary mt-5">
              {t("startSearching")}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
