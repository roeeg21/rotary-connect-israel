import { PersonRow } from "@/components/PersonRow";
import { getRelationshipLabel, type Relationship } from "@/data/family-members";
import { useI18n } from "@/lib/i18n";
import type { SearchResult } from "@/lib/smart-search";

/** A search result as one row. Render inside a PersonList. */
export function SearchResultCard({ result }: { result: SearchResult }) {
  const { t, lang } = useI18n();
  const isFamily = result.type === "family";
  const primaryName = result.primaryMemberName?.[lang];

  // Relatives have no page of their own, so they open the member's profile
  const profileId = isFamily ? (result.primaryMemberId ?? result.id) : result.id;
  const relation =
    isFamily && result.relationship && primaryName
      ? `${getRelationshipLabel(result.relationship as Relationship, lang)} ${t("of")} ${primaryName}`
      : null;

  return (
    <PersonRow
      profileId={profileId}
      name={result.name[lang]}
      photo={result.member?.photo}
      role={result.jobTitle?.[lang] || result.profession?.[lang]}
      company={result.workplace}
      details={[relation, result.location?.[lang], result.member?.clubName?.[lang]]}
      savable={!isFamily}
    />
  );
}
