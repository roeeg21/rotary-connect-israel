import { enforceIpLimit, enforceLimit, LIMITS } from "./rate-limit.server";
import { requireRegistrationOwner } from "./registration-owner.server";

/** Every chat message counts, from the page and from the mobile app. */
export async function enforceChatLimits(): Promise<void> {
  await enforceIpLimit(LIMITS.chatPerIp);
  await enforceLimit(LIMITS.chatPerOwner, requireRegistrationOwner());
}
