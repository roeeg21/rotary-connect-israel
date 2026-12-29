import { members, type Bi, type Member } from "@/data/members";

/** Distinct values of a member field with how many members have each, largest first. */
export function countBy(get: (m: Member) => Bi[]) {
  const map = new Map<string, Bi & { count: number }>();
  for (const member of members) {
    for (const value of get(member)) {
      map.set(value.en, { ...value, count: (map.get(value.en)?.count ?? 0) + 1 });
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}
