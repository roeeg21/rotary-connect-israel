import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { PasswordField } from "@/components/registration/PasswordField";
import { PhotoPicker } from "@/components/registration/PhotoPicker";
import { PrivacyFields } from "@/components/registration/PrivacyFields";
import { changePassword, deleteMyAccount, updateMyPrivacy } from "@/lib/account.functions";
import { useAppState, type Account } from "@/lib/app-state";
import { authMessage } from "@/lib/auth-messages";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth-shared";
import { useI18n } from "@/lib/i18n";
import type { PrivacyChoices } from "@/lib/registration-input";
import type { Result } from "@/lib/server-result";

const NOTHING_SHOWN: PrivacyChoices = {
  allowSearch: false,
  showEmail: false,
  showPhone: false,
  showFamilyInfo: false,
};

/** Photo, privacy, password and account deletion for the signed-in person. */
export function AccountSettings({ account }: { account: Account }) {
  const { lang } = useI18n();
  const tr = (he: string, en: string) => (lang === "he" ? he : en);
  const { signIn, signOut } = useAppState();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ area: string; message: string }>();
  const [open, setOpen] = useState<"password" | "delete">();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeated, setRepeated] = useState("");

  const show = (area?: "password" | "delete") => {
    setOpen(area);
    setCurrent("");
    setNext("");
    setRepeated("");
    setProblem(undefined);
  };

  /** Runs one change and shows a failure next to the control that caused it. */
  async function run<T>(area: string, action: () => Promise<Result<T>>): Promise<T | undefined> {
    setBusy(true);
    setProblem(undefined);
    try {
      const result = await action();
      if (result.ok) return result.data;
      setProblem({ area, message: authMessage(result.code, lang) });
    } catch {
      setProblem({ area, message: authMessage(undefined, lang) });
    } finally {
      setBusy(false);
    }
    return undefined;
  }

  const savePrivacy = async (privacy: PrivacyChoices) => {
    const updated = await run("privacy", () => updateMyPrivacy({ data: privacy }));
    if (updated) signIn(updated);
  };

  const savePassword = async () => {
    if (next.length < MIN_PASSWORD_LENGTH || next !== repeated) {
      const code = next !== repeated ? "password_mismatch" : "password_too_short";
      setProblem({ area: "password", message: authMessage(code, lang) });
      return;
    }
    const data = { newPassword: next, ...(current && { currentPassword: current }) };
    if (!(await run("password", () => changePassword({ data })))) return;
    show();
    toast.success(
      tr("הסיסמה שונתה. מכשירים אחרים נותקו.", "Password changed. Other devices were signed out."),
    );
  };

  const deleteForever = async () => {
    const data = current ? { currentPassword: current } : {};
    if (!(await run("delete", () => deleteMyAccount({ data })))) return;
    signOut();
    toast.success(tr("החשבון נמחק", "Account deleted"));
    void navigate({ to: "/" });
  };

  const problemIn = (area: string) =>
    problem?.area === area && (
      <p role="alert" className="text-destructive mt-3 text-sm font-medium">
        {problem.message}
      </p>
    );
  const currentPassword = account.hasPassword !== false && (
    <PasswordField
      id="current-password"
      language={lang}
      label={tr("הסיסמה הנוכחית", "Current password")}
      hint={tr(
        "נכנסתם עכשיו עם קוד מהדוא״ל? אפשר להשאיר ריק.",
        "Just signed in with an emailed code? You can leave this empty.",
      )}
      value={current}
      onChange={setCurrent}
      autoComplete="current-password"
    />
  );

  return (
    <div className="divide-border mt-10 divide-y [&>section]:py-8">
      <section>
        <h2 className="mb-4 text-xl">{tr("תמונת פרופיל", "Profile photo")}</h2>
        <PhotoPicker
          language={lang}
          target="account"
          onChange={(photo) => {
            const { photo: _old, ...rest } = account;
            signIn(photo ? { ...rest, photo } : rest);
          }}
        />
      </section>

      <section>
        <h2 className="text-xl">{tr("מי רואה מה", "Who sees what")}</h2>
        <p className="text-muted-foreground mt-1 mb-3 text-sm">
          {tr("השינוי נשמר מיד.", "Changes are saved right away.")}
        </p>
        <PrivacyFields
          language={lang}
          value={account.privacy ?? NOTHING_SHOWN}
          onChange={(privacy) => void savePrivacy(privacy)}
          disabled={busy}
        />
        {problemIn("privacy")}
      </section>

      <section>
        <h2 className="text-xl">{tr("סיסמה", "Password")}</h2>
        {open === "password" ? (
          <form
            noValidate
            className="mt-4 max-w-sm space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void savePassword();
            }}
          >
            <input type="email" value={account.email} autoComplete="username" readOnly hidden />
            {currentPassword}
            <PasswordField
              id="new-password"
              language={lang}
              label={tr("סיסמה חדשה", "New password")}
              hint={tr(
                `לפחות ${MIN_PASSWORD_LENGTH} תווים`,
                `At least ${MIN_PASSWORD_LENGTH} characters`,
              )}
              value={next}
              onChange={setNext}
              autoComplete="new-password"
            />
            <PasswordField
              id="new-password-again"
              language={lang}
              label={tr("הסיסמה החדשה שוב", "New password again")}
              value={repeated}
              onChange={setRepeated}
              autoComplete="new-password"
            />
            {problemIn("password")}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy} className="btn btn-primary">
                {tr("שינוי הסיסמה", "Change password")}
              </button>
              <button type="button" onClick={() => show()} className="btn btn-secondary">
                {tr("ביטול", "Cancel")}
              </button>
            </div>
          </form>
        ) : (
          <button type="button" onClick={() => show("password")} className="btn btn-secondary mt-4">
            {tr("שינוי הסיסמה", "Change password")}
          </button>
        )}
      </section>

      <section>
        <h2 className="text-xl">{tr("מחיקת החשבון", "Delete account")}</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          {tr(
            "הפרופיל, התמונה ופרטי המשפחה יימחקו לתמיד. אי אפשר לבטל את זה.",
            "Your profile, photo and family details are deleted for good. This can't be undone.",
          )}
        </p>
        {open === "delete" ? (
          <form
            noValidate
            className="mt-4 max-w-sm space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void deleteForever();
            }}
          >
            {currentPassword}
            {problemIn("delete")}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy} className="btn btn-secondary text-destructive">
                {tr("מחיקת החשבון לתמיד", "Delete account forever")}
              </button>
              <button type="button" onClick={() => show()} className="btn btn-secondary">
                {tr("להשאיר את החשבון", "Keep account")}
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => show("delete")}
            className="btn btn-secondary text-destructive mt-4"
          >
            {tr("מחיקת החשבון", "Delete account")}
          </button>
        )}
      </section>
    </div>
  );
}
