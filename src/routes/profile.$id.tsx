import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, BadgeCheck, Bookmark, MapPin, Share2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { ContactDialog } from "@/components/ContactDialog";
import { PersonAvatar } from "@/components/PersonAvatar";
import { Tag } from "@/components/Tag";
import { getFamilyMembers, getRelationshipLabel } from "@/data/family-members";
import { memberById } from "@/data/members";
import { useAppState } from "@/lib/app-state";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/profile/$id")({
  loader: ({ params }) => {
    const member = memberById(params.id);
    if (!member) throw notFound();
    return { member };
  },
  head: ({ loaderData }) => {
    if (!loaderData) {
      return {
        meta: [{ title: "Profile unavailable" }, { name: "robots", content: "noindex" }],
      };
    }
    const m = loaderData.member;
    const title = `${m.name.en} — ${m.position.en}, ${m.company} | Rotary Connect Israel`;
    const description = `${m.name.en}, ${m.position.en} at ${m.company}. ${m.clubName.en}. Can help with ${m.helpWith.map((h) => h.en).join(", ")}.`;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
      ],
    };
  },
  component: ProfilePage,
});

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-border border-t py-7 md:grid md:grid-cols-[11rem_minmax(0,1fr)] md:gap-6">
      <h2 className="text-base">{title}</h2>
      <div className="mt-3 md:mt-0">{children}</div>
    </section>
  );
}

function ProfilePage() {
  const { member } = Route.useLoaderData();
  const { t, lang, dir } = useI18n();
  const { isSaved, toggleSaved, addRecentlyViewed, recentSearches } = useAppState();
  const saved = isSaved(member.id);
  const Back = dir === "rtl" ? ArrowRight : ArrowLeft;
  const [contactOpen, setContactOpen] = useState(false);
  const name = member.name[lang];
  const lastSearch = recentSearches[0];

  useEffect(() => {
    addRecentlyViewed(member.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member.id]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success(t("linkCopied"));
    } catch {
      toast.error(t("linkCopyFailed"));
    }
  }

  const backContent = (
    <>
      <Back className="size-4" aria-hidden />
      {t("backToSearch")}
    </>
  );
  const facts: [string, string][] = [
    [t("company"), member.company],
    [t("position"), member.position[lang]],
    [t("profession"), member.profession[lang]],
    [t("specialty"), member.specialty[lang]],
    [t("industry"), member.industry[lang]],
  ];

  return (
    <div className="container-app py-4 sm:py-8">
      <div className="mx-auto max-w-3xl">
        {lastSearch ? (
          <Link to="/search" search={{ q: lastSearch }} className="text-link gap-2 text-sm">
            {backContent}
          </Link>
        ) : (
          <Link to="/" className="text-link gap-2 text-sm">
            {backContent}
          </Link>
        )}

        <header className="mt-4 flex items-start gap-4 sm:gap-6">
          <PersonAvatar name={name} photo={member.photo} size="xl" />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl sm:text-3xl">{name}</h1>
            <p className="mt-1">{member.position[lang]}</p>
            <p className="font-semibold">
              <bdi>{member.company}</bdi>
            </p>
            <div className="text-muted-foreground mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
              <span className="inline-flex items-center gap-1.5">
                <BadgeCheck className="text-primary size-4" aria-hidden />
                <span className="sr-only">{t("verified")}: </span>
                {member.clubName[lang]}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4" strokeWidth={1.75} aria-hidden />
                {member.city[lang]}
              </span>
              {member.accountType === "family" && member.familyOf && (
                <span>
                  {t("familyOf")} {member.familyOf[lang]}
                </span>
              )}
            </div>
          </div>
        </header>

        <div className="mt-6 flex gap-2">
          <button
            type="button"
            onClick={() => setContactOpen(true)}
            className="btn btn-primary min-h-12 flex-1 sm:flex-none sm:px-8"
          >
            {t("contactPerson")} {name.split(" ")[0]}
          </button>
          <button
            type="button"
            onClick={() => toggleSaved(member.id)}
            aria-label={saved ? t("removeSaved") : t("save")}
            className="btn btn-secondary min-h-12 px-3.5 sm:px-5"
          >
            <Bookmark
              className={cn("size-5", saved && "text-primary fill-current")}
              strokeWidth={1.75}
              aria-hidden
            />
            <span className="hidden sm:inline">{saved ? t("saved") : t("save")}</span>
          </button>
          <button
            type="button"
            onClick={() => void copyLink()}
            aria-label={t("share")}
            className="btn btn-secondary min-h-12 px-3.5 sm:px-5"
          >
            <Share2 className="size-5" strokeWidth={1.75} aria-hidden />
            <span className="hidden sm:inline">{t("share")}</span>
          </button>
        </div>

        <ContactDialog
          open={contactOpen}
          onOpenChange={setContactOpen}
          name={name}
          position={member.position[lang]}
          company={member.company}
          photo={member.photo}
          contactInfo={member.contactInfo}
        />

        <div className="mt-8">
          {member.helpWith.length > 0 && (
            <Section title={t("canHelpWith")}>
              <ul className="space-y-1.5">
                {member.helpWith.map((h) => (
                  <li key={h.en} className="font-medium">
                    {h[lang]}
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title={t("about")}>
            <p className="max-w-prose">{member.about[lang]}</p>
          </Section>

          <Section title={t("professional")}>
            <dl className="space-y-3 text-sm">
              {facts.map(([label, value]) => (
                <div key={label} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-4">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium">
                    <bdi>{value}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
          </Section>

          {member.expertise.length > 0 && (
            <Section title={t("expertise")}>
              <div className="flex flex-wrap gap-2">
                {member.expertise.map((e) => (
                  <Tag key={e.en}>{e[lang]}</Tag>
                ))}
              </div>
            </Section>
          )}

          <Section title={t("rotary")}>
            <p>{member.clubName[lang]}</p>
            <p className="text-muted-foreground text-sm">
              {t("memberSince")} {member.memberSince}
            </p>
            {member.rotaryRole && (
              <p className="text-muted-foreground text-sm">{member.rotaryRole[lang]}</p>
            )}
          </Section>

          <Section title={t("languages")}>
            <p>{member.languages.map((l) => l[lang]).join(", ")}</p>
          </Section>

          {member.accountType === "member" && <FamilySection memberId={member.id} />}
        </div>
      </div>
    </div>
  );
}

function FamilySection({ memberId }: { memberId: string }) {
  const { t, lang } = useI18n();
  const order = ["spouse", "child"];
  const rank = (r: string) => (order.includes(r) ? order.indexOf(r) : order.length);
  const family = [...getFamilyMembers(memberId)].sort(
    (a, b) => rank(a.relationship) - rank(b.relationship),
  );
  if (family.length === 0) return null;

  return (
    <Section title={t("family")}>
      <ul className="space-y-5">
        {family.map((person) => (
          <li key={person.id}>
            <p className="font-semibold">
              {person.firstName[lang]} {person.lastName[lang]}
            </p>
            <p className="text-muted-foreground text-sm">
              {getRelationshipLabel(person.relationship, lang)}
              {person.age && !person.isMinor
                ? `, ${lang === "he" ? `${t("age")} ${person.age}` : `${person.age} ${t("yearsOld")}`}`
                : ""}
            </p>
            {person.profession && (
              <p className="text-sm">{person.jobTitle?.[lang] || person.profession[lang]}</p>
            )}
            {person.workplace && (
              <p className="text-sm">
                <bdi>{person.workplace}</bdi>
              </p>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
