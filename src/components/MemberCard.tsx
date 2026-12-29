import { PersonRow } from "@/components/PersonRow";
import type { Member } from "@/data/members";
import { useI18n } from "@/lib/i18n";

/** A member as one row. Render inside a PersonList. */
export function MemberCard({ member }: { member: Member }) {
  const { lang, t } = useI18n();

  return (
    <PersonRow
      profileId={member.id}
      name={member.name[lang]}
      photo={member.photo}
      role={member.position[lang]}
      company={member.company}
      details={[
        member.city[lang],
        member.clubName[lang],
        member.accountType === "family" && member.familyOf
          ? `${t("familyOf")} ${member.familyOf[lang]}`
          : null,
      ]}
    />
  );
}
