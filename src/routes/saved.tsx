import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";

import { MemberCard } from "@/components/MemberCard";
import { PersonList } from "@/components/PersonRow";
import { memberById, type Member } from "@/data/members";
import { useAppState } from "@/lib/app-state";
import { useI18n } from "@/lib/i18n";
import { getSavedPeople } from "@/lib/search.functions";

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
  const { saved, account } = useAppState();
  // Only registered people need the server, and it answers only signed-in visitors
  const registeredIds = saved.filter((id) => !memberById(id)).slice(0, 200);
  const { data: registered, isLoading } = useQuery({
    queryKey: ["savedPeople", account?.email ?? null, registeredIds],
    queryFn: async () => {
      const people = await getSavedPeople({ data: { ids: registeredIds } });
      return people.ok ? people.data : [];
    },
    enabled: registeredIds.length > 0,
    placeholderData: (previous, query) =>
      query?.queryKey[1] === (account?.email ?? null) ? previous : undefined,
    gcTime: 60_000,
  });
  const list = saved
    .map((id) => memberById(id) ?? registered?.find((m) => m.id === id))
    .filter((m): m is Member => !!m);

  return (
    <div className="container-app pt-10 lg:pt-16">
      <div>
        <h1 className="page-title">{t("savedTitle")}</h1>
        {list.length > 0 ? (
          <div className="mt-8">
            <p className="text-muted-foreground -mt-5 mb-8 text-lg">{t("savedIntro")}</p>
            <PersonList>
              {list.map((m) => (
                <MemberCard key={m.id} member={m} />
              ))}
            </PersonList>
          </div>
        ) : isLoading ? null : (
          <div className="mt-6">
            <p className="text-xl font-bold">{t("savedEmpty")}</p>
            <p className="text-muted-foreground mt-2 max-w-md text-lg">{t("savedEmptyHint")}</p>
            <Link to="/" className="btn btn-primary mt-6 min-h-12">
              {t("startSearching")}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
