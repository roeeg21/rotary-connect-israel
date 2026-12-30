/** Last step of both the chat and the form: prove the email, choose privacy, create the account. */
import { Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import type { AccountView } from "@/lib/accounts.server";
import { authMessage } from "@/lib/auth-messages";
import { CODE_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/auth-shared";
import {
  completeRegistration,
  getRegistrationStatus,
  sendRegistrationCode,
  verifyRegistrationCode,
} from "@/lib/registration.functions";
import type { PrivacyChoices } from "@/lib/registration-input";
import { CodeInput } from "./CodeInput";
import { PasswordField } from "./PasswordField";
import { CheckboxRow, PrivacyFields } from "./PrivacyFields";

export type FinishRegistrationProps = {
  language: "he" | "en";
  email: string;
  source: { type: "form"; draftId: string } | { type: "chat"; sessionId: string };
  hasFamily: boolean;
  beforeSubmit?: (() => Promise<void>) | undefined;
  onEditEmail: () => void;
  onDone: (account: AccountView) => void;
};

type Step = "loading" | "unavailable" | "send" | "code" | "details";

export function FinishRegistration({
  language,
  email,
  source,
  hasFamily,
  beforeSubmit,
  onEditEmail,
  onDone,
}: FinishRegistrationProps) {
  const tr = (he: string, en: string) => (language === "he" ? he : en);
  const [step, setStep] = useState<Step>("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [sessionKey, setSessionKey] = useState("");
  const [code, setCode] = useState("");
  const [needsPassword, setNeedsPassword] = useState(true);
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [consent, setConsent] = useState({
    dataAccuracy: false,
    privacyNotice: false,
    familyDataProcessing: false,
    marketingCommunications: false,
  });
  // Nothing personal is shown to others unless the person turns it on.
  const [privacy, setPrivacy] = useState<PrivacyChoices>({
    allowSearch: false,
    showEmail: false,
    showPhone: false,
    showFamilyInfo: false,
  });
  const heading = useRef<HTMLHeadingElement>(null);

  const loadStatus = useCallback(async () => {
    setStep("loading");
    setError(undefined);
    try {
      const result = await getRegistrationStatus({ data: { email } });
      if (!result.ok) {
        setError(result.code);
        setStep("unavailable");
        return;
      }
      setNeedsPassword(result.data.needsPassword);
      if ("privacy" in result.data && result.data.privacy) setPrivacy(result.data.privacy);
      setStep(result.data.emailVerified ? "details" : "send");
    } catch {
      setError("network");
      setStep("unavailable");
    }
  }, [email]);
  useEffect(() => void loadStatus(), [loadStatus]);
  useEffect(() => {
    if (step === "details" || step === "send") heading.current?.focus();
  }, [step]);

  /** Runs one server action with shared busy and error handling. */
  async function run(action: () => Promise<string | undefined>) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      setError(await action());
    } catch {
      setError("network");
    } finally {
      setBusy(false);
    }
  }

  const send = () =>
    run(async () => {
      const result = await sendRegistrationCode({ data: { email } });
      if (!result.ok) return result.code;
      setSessionKey(result.data.sessionKey);
      setCode("");
      setStep("code");
      return undefined;
    });

  const verify = (entered: string) =>
    run(async () => {
      const result = await verifyRegistrationCode({ data: { sessionKey, code: entered } });
      if (!result.ok) {
        setCode("");
        return result.code;
      }
      setStep("details");
      return undefined;
    });

  const submit = () =>
    run(async () => {
      if (needsPassword && password.length < MIN_PASSWORD_LENGTH) return "password_too_short";
      if (needsPassword && password !== repeated) return "password_mismatch";
      if (!consent.dataAccuracy || !consent.privacyNotice) return "consent_required";
      if (hasFamily && !consent.familyDataProcessing) return "family_consent_required";
      await beforeSubmit?.();
      const result = await completeRegistration({
        data: { source, privacy, consent, ...(needsPassword && { password }) },
      });
      if (!result.ok) {
        // The proof of email lasts two hours; ask for a new code when it ran out.
        if (result.code === "email_unverified") setStep("send");
        return result.code;
      }
      onDone(result.data);
      return undefined;
    });

  const errorMessage = error && (
    <div id="finish-error" role="alert" className="text-destructive mt-4 text-sm font-medium">
      <p>{authMessage(error, language)}</p>
      {error === "account_exists" && (
        <Link to="/login" className="text-link">
          {tr("כניסה לחשבון", "Sign in")}
        </Link>
      )}
    </div>
  );
  const spinner = busy && <Loader2 className="size-5 animate-spin" aria-hidden />;

  if (step === "loading") {
    return (
      <p role="status" className="text-muted-foreground flex items-center gap-2">
        <Loader2 className="size-5 animate-spin" aria-hidden />
        {tr("רגע אחד…", "One moment…")}
      </p>
    );
  }

  if (step === "unavailable") {
    return (
      <div>
        {errorMessage}
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" onClick={() => void loadStatus()} className="btn btn-primary">
            {tr("לנסות שוב", "Try again")}
          </button>
          <button type="button" onClick={onEditEmail} className="btn btn-secondary">
            {tr("חזרה לפרטים", "Back to my details")}
          </button>
        </div>
      </div>
    );
  }

  if (step === "send" || step === "code") {
    return (
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-2xl outline-none">
          {tr("אישור כתובת הדוא״ל", "Confirm your email")}
        </h2>
        <p className="text-muted-foreground mt-2">
          {step === "send"
            ? tr("נשלח קוד קצר אל", "We'll send a short code to")
            : tr(
                `שלחנו קוד בן ${CODE_LENGTH} ספרות אל`,
                `We sent a ${CODE_LENGTH}-digit code to`,
              )}{" "}
          <bdi className="text-foreground font-semibold break-all">{email}</bdi>
        </p>
        <div className="mt-6">
          {step === "code" && (
            <CodeInput
              id="finish-code"
              label={tr("הקוד מהדוא״ל", "Code from the email")}
              value={code}
              onChange={setCode}
              onComplete={(entered) => void verify(entered)}
              disabled={busy}
              errorId={error ? "finish-error" : undefined}
            />
          )}
          {errorMessage}
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void send()}
              disabled={busy}
              className={`btn ${step === "send" ? "btn-primary" : "btn-secondary"}`}
            >
              {spinner}
              {step === "send"
                ? tr("שליחת קוד", "Send code")
                : tr("שליחת קוד חדש", "Send a new code")}
            </button>
            <button type="button" onClick={onEditEmail} className="btn btn-secondary">
              {tr("שינוי הכתובת", "Change email")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2 ref={heading} tabIndex={-1} className="text-2xl outline-none">
        {tr("כמה בחירות אחרונות", "A few last choices")}
      </h2>

      {needsPassword && (
        <div className="mt-6 space-y-4">
          {/* Tells password managers which account the new password belongs to. */}
          <input type="email" value={email} autoComplete="username" readOnly hidden />
          <PasswordField
            id="finish-password"
            language={language}
            label={tr("סיסמה", "Password")}
            hint={tr(
              `לפחות ${MIN_PASSWORD_LENGTH} תווים`,
              `At least ${MIN_PASSWORD_LENGTH} characters`,
            )}
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
          />
          <PasswordField
            id="finish-password-again"
            language={language}
            label={tr("הסיסמה שוב", "Password again")}
            value={repeated}
            onChange={setRepeated}
            autoComplete="new-password"
          />
        </div>
      )}

      <fieldset className="border-border mt-8 border-t pt-6">
        <legend className="sr-only">{tr("מי רואה מה", "Who sees what")}</legend>
        <h3 className="text-lg">{tr("מי רואה מה", "Who sees what")}</h3>
        <p className="text-muted-foreground mt-1 mb-2 text-sm">
          {tr("אפשר לשנות בכל רגע בדף הפרופיל שלי.", "You can change this anytime in My profile.")}
        </p>
        <PrivacyFields
          language={language}
          value={privacy}
          onChange={setPrivacy}
          showFamily={hasFamily}
        />
      </fieldset>

      <fieldset className="border-border mt-6 border-t pt-6">
        <legend className="sr-only">{tr("אישורים", "Confirmations")}</legend>
        <h3 className="text-lg">{tr("אישורים", "Confirmations")}</h3>
        <div className="mt-2 space-y-1">
          <CheckboxRow
            id="consent-accuracy"
            required
            label={tr("הפרטים שמסרתי נכונים", "The details I gave are correct")}
            checked={consent.dataAccuracy}
            onChange={(dataAccuracy) => setConsent({ ...consent, dataAccuracy })}
          />
          <CheckboxRow
            id="consent-privacy"
            required
            label={
              <>
                {tr("קראתי את", "I have read the")}{" "}
                <a
                  href="/privacy"
                  target="_blank"
                  rel="noopener"
                  className="font-semibold underline"
                >
                  {tr("הודעת הפרטיות", "privacy notice")}
                </a>{" "}
                {tr("ואני מסכים/ה לה", "and agree to it")}
              </>
            }
            checked={consent.privacyNotice}
            onChange={(privacyNotice) => setConsent({ ...consent, privacyNotice })}
          />
          {hasFamily && (
            <CheckboxRow
              id="consent-family"
              required
              label={tr(
                "בני המשפחה שמסרתי את פרטיהם הסכימו לכך",
                "The family members whose details I gave have agreed",
              )}
              checked={consent.familyDataProcessing}
              onChange={(familyDataProcessing) => setConsent({ ...consent, familyDataProcessing })}
            />
          )}
          <CheckboxRow
            id="consent-updates"
            label={tr("אשמח לקבל עדכונים מרוטרי ישראל", "Send me updates from Rotary Israel")}
            checked={consent.marketingCommunications}
            onChange={(marketingCommunications) =>
              setConsent({ ...consent, marketingCommunications })
            }
          />
        </div>
      </fieldset>

      {errorMessage}
      <div className="mt-6 flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="btn btn-primary min-h-12 px-8">
          {spinner}
          {needsPassword
            ? tr("יצירת החשבון", "Create account")
            : tr("שמירת הפרופיל", "Save profile")}
        </button>
        <button type="button" onClick={onEditEmail} disabled={busy} className="btn btn-secondary">
          {tr("חזרה לפרטים", "Back to my details")}
        </button>
      </div>
    </form>
  );
}
