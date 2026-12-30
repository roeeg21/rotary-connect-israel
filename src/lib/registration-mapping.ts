/** Turns a finished chat into the same record the form produces, so both end up as one kind of account. */
import type { ConversationState } from "./conversation";
import { ageFromBirthDate, eligibleChildren } from "./registration-interview";
import type { RegistrationData } from "./registration-schema";

const FRAMEWORKS = {
  idf: "idf",
  national_service: "national_service",
  police: "other_security",
  security: "other_security",
  none: "none",
} as const;
const LEVELS = {
  high_school: "other",
  associate: "professional_certificate",
  professional: "professional_certificate",
  bachelor: "bachelor",
  master: "master",
  doctorate: "doctorate",
  other: "other",
} as const;
const INTERESTS = {
  business: "business",
  technology: "technology",
  health: "medicine",
  education: "education",
  arts: "arts",
  sports: "sports",
  environment: "environment",
  community: "community_service",
  finance: "finance",
  legal: "law",
  real_estate: "real_estate",
  other: "other",
} as const;
const EMPLOYMENT = {
  employed: "employed",
  self_employed: "self_employed",
  retired: "retired",
  seeking: "not_employed",
  other: undefined,
} as const;

const adultAge = (age: number | undefined) => (age && age >= 18 && age <= 130 ? age : undefined);

export function chatToRegistrationData(state: ConversationState): Partial<RegistrationData> {
  const p = state.profile;
  const military = p.military;
  const served =
    military?.served ??
    (military?.framework ? military.framework !== "none" : undefined) ??
    p.militaryService;
  const data: Partial<RegistrationData> = {
    firstName: p.firstName,
    lastName: p.lastName,
    email: p.email,
    phone: state.contactInfo?.phone || p.phone,
    dateOfBirth: p.dateOfBirth,
    age: adultAge(p.age),
    city: p.city,
    country: p.country,
    contactInfo: Object.keys(state.contactInfo ?? {}).length ? state.contactInfo : undefined,
    clubId: state.clubId,
    customClub: state.customClub,
    previousClub: state.previousClub,
    joinYear: state.joinYear || state.rotaryJoinDate?.slice(0, 4),
    rotaryJoinDate: state.rotaryJoinDate,
    rotaryPositions: state.rotaryPositions?.map((position) => ({
      title: position.title,
      fromYear: position.fromYear,
      toYear: position.toYear,
      level: position.level === "national" ? "other" : position.level,
    })),
    employmentStatus: p.employmentStatus && EMPLOYMENT[p.employmentStatus],
    retirementYear: p.retirementYear,
    currentEmployment:
      p.workplace || p.profession || p.jobTitle || p.industry
        ? {
            employer: p.workplace,
            role: p.profession || p.jobTitle,
            jobTitle: p.jobTitle,
            industry: p.industry,
            description: p.experience,
          }
        : undefined,
    hasHigherEducation: p.hasHigherEducation,
    educationHistory: p.educationHistory?.length
      ? p.educationHistory.map((record) => ({
          level: record.level && LEVELS[record.level],
          degree: record.degree,
          fieldOfStudy: record.fieldOfStudy,
          specialization: record.specialization,
          institution: record.institution,
          graduationYear: record.graduationYear,
          completedDuringMilitaryService: record.completedDuringMilitaryService,
        }))
      : undefined,
    military:
      served === undefined
        ? undefined
        : {
            served,
            framework: military?.framework && FRAMEWORKS[military.framework],
            unit: military?.unit,
            role: military?.role,
            dischargeRank: military?.dischargeRank ?? p.militaryDischargeRank,
            dischargeYear: military?.dischargeYear,
            commandExperience: military?.commandExperience,
          },
    interests: {
      categories: p.interestCategories?.map((category) => INTERESTS[category]),
      customInterests: p.interests,
      hobbies: p.hobbies,
      expertise: [...new Set([...(p.expertise ?? []), ...(p.skills ?? [])])],
      volunteering: p.volunteering,
      communityActivities: p.boards,
      willingToShare: p.helpWith,
      additionalInfo: [p.shortBio, p.goals].filter(Boolean).join("\n") || undefined,
    },
    hasSpouse: state.hasSpouse,
    spouse:
      state.hasSpouse && state.spouse
        ? {
            firstName: state.spouse.firstName,
            lastName: state.spouse.lastName,
            age: adultAge(state.spouse.age),
            profession: state.spouse.profession || state.spouse.jobTitle,
            employment: state.spouse.workplace
              ? {
                  employer: state.spouse.workplace,
                  role: state.spouse.jobTitle || state.spouse.profession,
                  industry: state.spouse.industry,
                }
              : undefined,
            education: state.spouse.educationHistory?.[0],
          }
        : undefined,
    hasChildren: state.hasChildren,
    hasEligibleChildren: state.hasEligibleChildren,
    children: eligibleChildren(state).map((child) => ({
      firstName: child.name,
      birthYear: child.dateOfBirth?.slice(0, 4),
      age: child.dateOfBirth ? ageFromBirthDate(child.dateOfBirth) : child.age,
      profession: child.profession,
      employment: child.workplace ? { employer: child.workplace } : undefined,
      education:
        child.education || child.institution
          ? {
              fieldOfStudy: child.education,
              institution: child.institution,
              graduationYear: child.graduationYear,
            }
          : undefined,
    })),
    registrationMethod: "chat",
  };
  return dropEmpty(data) as Partial<RegistrationData>;
}

/** Removes undefined values, blank text and empty lists or objects; keeps false and 0. */
export function dropEmpty(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(dropEmpty).filter((item) => item !== undefined);
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value)
      .map(([key, item]) => [key, dropEmpty(item)] as const)
      .filter(([, item]) => item !== undefined && !(Array.isArray(item) && !item.length));
    return entries.length ? Object.fromEntries(entries) : undefined;
  }
  return value === null || value === "" ? undefined : value;
}
