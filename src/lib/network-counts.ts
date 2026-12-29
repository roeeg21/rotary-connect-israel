import { members, type Bi, type Member } from "@/data/members";

export type Category = Bi & { count: number; people: Member[] };

/** Distinct values of a member field with the members who have each, largest first. */
export function countBy(get: (m: Member) => Bi[]): Category[] {
  const map = new Map<string, Category>();
  for (const member of members) {
    for (const value of get(member)) {
      const entry = map.get(value.en) ?? { ...value, count: 0, people: [] };
      entry.count += 1;
      entry.people.push(member);
      map.set(value.en, entry);
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}
