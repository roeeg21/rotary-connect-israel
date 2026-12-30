/** CONTRACT STUB: the account work owns this file and replaces it. The props must stay. */
import type { AccountView } from "@/lib/accounts.server";

export type FinishRegistrationProps = {
  language: "he" | "en";
  email: string;
  source: { type: "form"; draftId: string } | { type: "chat"; sessionId: string };
  hasFamily: boolean;
  beforeSubmit?: (() => Promise<void>) | undefined;
  onEditEmail: () => void;
  onDone: (account: AccountView) => void;
};

export function FinishRegistration(_props: FinishRegistrationProps) {
  return null;
}
