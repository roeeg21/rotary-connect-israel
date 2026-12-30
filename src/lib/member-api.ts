/**
 * Data helpers for the public JSON API used by the mobile app.
 */
import { familyMembers, type FamilyMember } from "@/data/family-members";
import { memberById, type Bi, type Member } from "@/data/members";
import type { PeopleCorpus } from "./smart-search";

const EMPTY: Bi = { he: "", en: "" };

function familyMemberAsProfile(person: FamilyMember, primary: Member): Member {
  return {
    id: person.id,
    name: {
      he: `${person.firstName.he} ${person.lastName.he}`,
      en: `${person.firstName.en} ${person.lastName.en}`,
    },
    position: person.jobTitle ?? person.profession ?? EMPTY,
    company: person.workplace ?? "",
    profession: person.profession ?? EMPTY,
    specialty: EMPTY,
    industry: person.industry ?? EMPTY,
    city: person.location ?? EMPTY,
    club: primary.club,
    clubName: primary.clubName,
    memberSince: primary.memberSince,
    about: person.bio ?? EMPTY,
    expertise: [],
    helpWith: [],
    languages: [],
    accountType: "family",
    familyOf: primary.name,
    ...(person.profileImage && { photo: person.profileImage }),
  };
}

/**
 * A member, or a searchable family member shaped like one. Hidden people (minors) are never returned.
 * Registered people are found only when the caller passes the corpus this viewer may see.
 */
export function profileById(id: string, corpus?: PeopleCorpus): Member | undefined {
  const findMember = (memberId: string) =>
    memberById(memberId) ?? corpus?.members.find((m) => m.id === memberId);
  const member = findMember(id);
  if (member) return member;

  const isPerson = (f: FamilyMember) => f.id === id && f.searchable;
  const person = familyMembers.find(isPerson) ?? corpus?.family.find(isPerson);
  const primary = person && findMember(person.primaryMemberId);
  return person && primary ? familyMemberAsProfile(person, primary) : undefined;
}

/** Whole number within [min, max]; missing or invalid values give the fallback. */
export function parseCount(value: unknown, fallback: number, min: number, max: number): number {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
}

/** The mobile client shows `message`; `error` is what the web routes return. */
export function apiError(message: string, status: number): Response {
  return Response.json({ error: message, message }, { status });
}
