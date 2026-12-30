/** Fictional accounts shared by the search tests. */
import { ObjectId } from "mongodb";
import type { UserDocument } from "./accounts.server";

/** Values that must never reach the index or another member. */
export const SECRETS = [
  "1961-04-17",
  "scrypt$secret-hash",
  "Unit-8877",
  "Sergeant-Major-Q",
  "volunteer-secret",
  "previous-club-secret",
  "facebook-secret",
  "dana.private@example.com",
  "050-765-4321",
  "youngchild",
  "Herzl 14",
];

/** An account in the current registration shape. */
export function newUser(changes: Partial<UserDocument> = {}): UserDocument {
  return {
    _id: new ObjectId(),
    email: "dana.private@example.com",
    emailLower: "dana.private@example.com",
    passwordHash: "scrypt$secret-hash",
    firstName: "דנה",
    lastName: "זוהרי",
    phone: "050-765-4321",
    dateOfBirth: "1961-04-17",
    age: 65,
    city: "Herzl 14, חיפה",
    clubId: "haifa",
    club: "haifa",
    joinYear: "2011",
    previousClub: "previous-club-secret",
    rotaryPositions: [{ title: "נשיאה" }],
    socialProfiles: { facebook: "facebook-secret" },
    currentEmployment: { role: "הידרולוגית", employer: "מכון המים", industry: "סביבה" },
    hasHigherEducation: true,
    educationHistory: [{ fieldOfStudy: "הנדסת מים", institution: "הטכניון" }],
    military: { served: true, unit: "Unit-8877", dischargeRank: "Sergeant-Major-Q" },
    interests: {
      expertise: ["התפלה", "ניהול משברי מים"],
      willingToShare: ["ייעוץ לסטארטאפים"],
      hobbies: ["שחייה"],
      categories: ["environment"],
      volunteering: "volunteer-secret",
      additionalInfo:
        "מומחית למים. בת 65. שירתתי בצבא ביחידה Unit-8877. נשואה לעומרי. כתבו לי dana.private@example.com או 050-765-4321.",
    },
    hasSpouse: true,
    spouse: {
      firstName: "עומרי",
      lastName: "זוהרי",
      age: 66,
      profession: "וטרינר",
      employment: { employer: "המרפאה הירוקה" },
    },
    hasChildren: true,
    children: [
      { firstName: "נועם", age: 31, profession: "קרטוגרף" },
      { firstName: "youngchild", birthYear: String(new Date().getFullYear() - 20) },
    ],
    privacy: { allowSearch: true, showEmail: false, showPhone: false, showFamilyInfo: true },
    consent: { dataAccuracy: true, privacyNotice: true, familyDataProcessing: true, timestamp: 1 },
    onboarded: true,
    emailVerified: true,
    photoId: "photo123",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...changes,
  };
}

/** An account saved by the previous chat, before the shared registration schema. */
export function oldUser(changes: Record<string, unknown> = {}): UserDocument {
  return {
    _id: new ObjectId(),
    email: "gil.old@example.com",
    emailLower: "gil.old@example.com",
    firstName: "Gil",
    lastName: "Tavori",
    dob: "1958-02-03",
    clubId: "eilat",
    club: "eilat",
    customClub: "",
    joinYear: "1999",
    socialProfiles: { facebook: "facebook-secret", instagram: "", linkedin: "" },
    me: {
      gender: "male",
      age: "68",
      education: "Oceanography",
      jobs: [
        { employer: "Reef Lab", role: "Marine biologist", from: "1990", to: "", description: "" },
      ],
      boards: "",
      hobbies: "Diving, Chess",
      militaryDischargeRank: "Sergeant-Major-Q",
    },
    interviewProfile: {
      city: "Eilat",
      dateOfBirth: "1958-02-03",
      languages: ["French"],
      helpWith: ["Reef surveys"],
    },
    married: "yes",
    spouse: { gender: "female", age: "60", education: "", jobs: [], boards: "", hobbies: "" },
    partnerProfile: {
      firstName: "Orna",
      profession: "Glassblower",
      age: 60,
      workplace: "Glass Co",
    },
    children: [
      { name: "Tal Tavori", dob: "1990-05-05", status: "", workplace: "Kite School" },
      { name: "youngchild", dob: `${new Date().getFullYear() - 10}-01-01`, status: "" },
    ],
    privacy: { allowSearch: true, showEmail: true, showPhone: false, showFamilyInfo: true },
    consent: { familyDataProcessing: true },
    onboarded: true,
    createdAt: new Date("2020-01-01"),
    updatedAt: new Date("2020-01-01"),
    ...changes,
  } as unknown as UserDocument;
}
