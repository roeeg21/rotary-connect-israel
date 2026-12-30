import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, BadgeCheck, Bookmark, MapPin, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ContactDialog } from "@/components/ContactDialog";
import { Shapes } from "@/components/brand/Shapes";
import { PersonAvatar } from "@/components/PersonAvatar";
import { getFamilyMembers, getRelationshipLabel, type FamilyMember } from "@/data/family-members";
import { memberById } from "@/data/members";
import { useAppState } from "@/lib/app-state";
import { useI18n } from "@/lib/i18n";
import { getRegisteredProfile } from "@/lib/search.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/profile/$id")({
  loader: async ({ params }) => {
    const member = memberById(params.id);
    if (member) return { member, family: getFamilyMembers(member.id), isRegistered: false };
    // Guests get the same answer for a registered person as for someone who does not exist
    const answer = await getRegisteredProfile({ data: { id: params.id } });
    if (!answer.ok) throw new Error("The profile could not be loaded");
    if (!answer.data) throw notFound();
    return { ...answer.data, isRegistered: true };
  },
  head: ({ loaderData }) => {
    if (!loaderData) {
      return {
        meta: [{ title: "Profile unavailable" }, { name: "robots", content: "noindex" }],
      };
    }
    const m = loaderData.member;
    if (loaderData.isRegistered) {
      return {
        meta: [
          { title: `${m.name.he} | Rotary Connect Israel` },
          { name: "robots", content: "noindex" },
        ],
      };
    }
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

function ProfilePage() {
  const { member, family } = Route.useLoaderData();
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
  const allFacts: [string, string][] = [
    [t("profession"), member.profession[lang]],
    [t("specialty"), member.specialty[lang]],
    [t("industry"), member.industry[lang]],
    [t("languages"), member.languages.map((l) => l[lang]).join(", ")],
    [t("memberSince"), member.memberSince ? String(member.memberSince) : ""],
    [t("rotary"), member.rotaryRole?.[lang] ?? ""],
  ];
  // Registered people may leave details out
  const facts = allFacts.filter(([, value]) => value);

  return (
    <div className="container-app pt-3 lg:pt-6">
      {lastSearch ? (
        <Link to="/search" search={{ q: lastSearch }} className="text-link gap-2">
          {backContent}
        </Link>
      ) : (
        <Link to="/" className="text-link gap-2">
          {backContent}
        </Link>
      )}

      {/* The same name badge as on the lists, full size */}
      <header className="bg-primary text-primary-foreground relative mt-3 overflow-hidden rounded-3xl">
        <Shapes />
        <div className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-white/25 px-6 py-4 text-sm font-semibold sm:px-10">
          <span className="inline-flex items-center gap-2">
            <BadgeCheck className="size-5" aria-hidden />
            <span className="sr-only">{t("verified")}: </span>
            {member.clubName[lang]}
          </span>
          {member.city[lang] && (
            <span className="inline-flex items-center gap-2">
              <MapPin className="size-4" strokeWidth={2} aria-hidden />
              {member.city[lang]}
            </span>
          )}
        </div>
        <div className="relative grid gap-6 p-6 sm:p-10 lg:grid-cols-[1fr_auto] lg:items-end lg:gap-10">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:gap-8">
            {/* Named so the avatar from the list travels here */}
            <span
              className="outline-gold m-2 w-fit shrink-0 rounded-full outline-2 outline-offset-6 outline-dashed"
              style={{ viewTransitionName: "person" }}
            >
              <PersonAvatar
                name={name}
                photo={member.photo}
                size="xl"
                className="text-primary bg-white"
              />
            </span>
            <div className="min-w-0">
              <h1 className="display">{name}</h1>
              <p className="mt-3 text-xl font-semibold">{member.position[lang]}</p>
              <p className="text-lg">
                <bdi>{member.company}</bdi>
              </p>
              {member.accountType === "family" && member.familyOf && (
                <p className="mt-1">
                  {t("familyOf")} {member.familyOf[lang]}
                </p>
              )}
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setContactOpen(true)}
              className="btn btn-gold focus-visible:outline-primary-foreground min-h-14 flex-1 text-base lg:px-8"
            >
              {t("contactPerson")} {name.split(" ")[0]}
            </button>
            <button
              type="button"
              onClick={() => toggleSaved(member.id)}
              aria-label={saved ? t("removeSaved") : t("save")}
              className={onBlueIcon}
            >
              <Bookmark
                className={cn("size-6", saved && "fill-current")}
                strokeWidth={1.75}
                aria-hidden
              />
            </button>
            <button
              type="button"
              onClick={() => void copyLink()}
              aria-label={t("share")}
              className={onBlueIcon}
            >
              <Share2 className="size-6" strokeWidth={1.75} aria-hidden />
            </button>
          </div>
        </div>
      </header>

      <ContactDialog
        open={contactOpen}
        onOpenChange={setContactOpen}
        name={name}
        position={member.position[lang]}
        company={member.company}
        photo={member.photo}
        contactInfo={member.contactInfo}
      />

      <div className="mt-12 grid gap-12 lg:mt-16 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-20">
        <div className="space-y-12">
          {member.helpWith.length > 0 && (
            <section>
              <h2 className="text-muted-foreground text-lg font-semibold tracking-normal">
                {t("canHelpWith")}
              </h2>
              <ul className="mt-2">
                {member.helpWith.map((h) => (
                  <li
                    key={h.en}
                    className="font-heading text-3xl leading-snug font-semibold tracking-tight sm:text-4xl sm:leading-snug"
                  >
                    {h[lang]}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {member.about[lang] && (
            <section>
              <h2 className="text-2xl">{t("about")}</h2>
              <p className="mt-3 max-w-prose text-lg leading-relaxed">{member.about[lang]}</p>
            </section>
          )}
          {member.expertise.length > 0 && (
            <section>
              <h2 className="text-2xl">{t("expertise")}</h2>
              <ul className="mt-3 flex flex-wrap gap-x-8">
                {member.expertise.map((e) => (
                  <li key={e.en}>
                    <Link to="/search" search={{ q: e[lang] }} className="text-link text-lg">
                      {e[lang]}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {member.accountType === "member" && <FamilySection people={family} />}
        </div>

        <dl className="divide-border border-foreground h-fit divide-y border-t-2">
          {facts.map(([label, value]) => (
            <div key={label} className="py-3.5">
              <dt className="text-muted-foreground text-sm">{label}</dt>
              <dd className="font-semibold">
                <bdi>{value}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

const onBlueIcon =
  "btn min-h-14 w-14 shrink-0 border border-white/40 px-0 hover:bg-white/15 focus-visible:outline-primary-foreground";

function FamilySection({ people }: { people: FamilyMember[] }) {
  const { t, lang } = useI18n();
  const order = ["spouse", "child"];
  const rank = (r: string) => (order.includes(r) ? order.indexOf(r) : order.length);
  const family = [...people].sort((a, b) => rank(a.relationship) - rank(b.relationship));
  if (family.length === 0) return null;

  return (
    <section>
      <h2 className="text-2xl">{t("family")}</h2>
      <ul className="mt-4 grid gap-x-10 gap-y-6 sm:grid-cols-2">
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
    </section>
  );
}
