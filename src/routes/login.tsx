import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, KeyRound, Loader2, Mail } from "lucide-react";
import { useState } from "react";

import { Shapes } from "@/components/brand/Shapes";
import { SpinningWheel } from "@/components/brand/SpinningWheel";
import { CodeInput } from "@/components/registration/CodeInput";
import { PasswordField } from "@/components/registration/PasswordField";
import { useAppState, type Account } from "@/lib/app-state";
import { authMessage } from "@/lib/auth-messages";
import { CODE_LENGTH } from "@/lib/auth-shared";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "כניסה לחשבון | Rotary Connect Israel" },
      { name: "description", content: "כניסה לרוטרי קונקט ישראל — רשת הקשרים של חברי רוטרי." },
      { property: "og:title", content: "Sign in to Rotary Connect Israel" },
      { property: "og:description", content: "Sign in to the Rotary Israel professional network." },
    ],
  }),
  component: LoginPage,
});

type LoginStep = "email" | "method" | "otp" | "password";

function LoginPage() {
  const { lang, t, dir } = useI18n();
  const navigate = useNavigate();
  const { signIn } = useAppState();

  const [step, setStep] = useState<LoginStep>("email");
  const [email, setEmail] = useState("");
  const [sessionKey, setSessionKey] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const he = lang === "he";
  const Arrow = dir === "rtl" ? ChevronLeft : ChevronRight;

  type Reply = {
    success: boolean;
    code?: string;
    sessionKey?: string;
    email?: string;
    user?: Account | null;
  };
  /** Sends one sign-in request. Returns the reply only when it succeeded. */
  const post = async (path: string, body: object): Promise<Reply | undefined> => {
    setError("");
    setIsLoading(true);
    try {
      const response = await fetch(`/api/auth/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as Reply;
      if (data.success) return data;
      setError(authMessage(data.code, lang));
    } catch {
      setError(authMessage(undefined, lang));
    } finally {
      setIsLoading(false);
    }
    return undefined;
  };

  const goTo = (next: LoginStep) => {
    setStep(next);
    setCode("");
    setPassword("");
    setError("");
  };

  const sendCode = async () => {
    const reply = await post("send-otp", { email });
    if (!reply?.sessionKey) return;
    setSessionKey(reply.sessionKey);
    goTo("otp");
  };

  const verifyCode = async (entered: string) => {
    const reply = await post("verify-otp", { sessionKey, code: entered });
    if (!reply) {
      setCode("");
    } else if (reply.user) {
      signIn(reply.user);
      void navigate({ to: "/" });
    } else {
      // The address is confirmed but has no account yet.
      void navigate({ to: "/register-form", search: { email: reply.email ?? email } });
    }
  };

  const signInWithPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    const reply = await post("verify-password", { email, password });
    if (!reply?.user) return;
    signIn(reply.user);
    void navigate({ to: "/" });
  };

  const titles: Record<LoginStep, string> = {
    email: he ? "כניסה לחשבון" : "Sign in",
    method: he ? "איך תרצו להיכנס?" : "How would you like to sign in?",
    otp: he ? "הזינו את הקוד" : "Enter the code",
    password: he ? "הזינו סיסמה" : "Enter your password",
  };
  const errorMessage = error && (
    <p id="login-error" role="alert" className="text-destructive mt-3 text-sm font-medium">
      {error}
    </p>
  );
  const changeMethod = (
    <button type="button" onClick={() => goTo("method")} disabled={isLoading} className="text-link">
      {he ? "כניסה בדרך אחרת" : "Sign in another way"}
    </button>
  );

  return (
    <div className="lg:-mb-24 lg:grid lg:min-h-[44rem] lg:grid-cols-2">
      <div className="mx-auto w-full max-w-lg px-5 py-10 sm:px-8 sm:py-16 lg:self-center">
        <h1 className="page-title">{titles[step]}</h1>
        {step !== "email" && (
          <p className="text-muted-foreground mt-2 text-sm">
            {step === "otp"
              ? he
                ? `שלחנו קוד בן ${CODE_LENGTH} ספרות אל`
                : `We sent a ${CODE_LENGTH}-digit code to`
              : he
                ? "החשבון של"
                : "Account:"}{" "}
            <bdi className="text-foreground font-semibold">{email}</bdi>
          </p>
        )}

        <div className="mt-8">
          {step === "email" && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                goTo("method");
              }}
            >
              <label htmlFor="login-email" className="field-label">
                {t("email")}
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                dir="ltr"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError("");
                }}
                className="field mt-1.5 h-12 rtl:text-right"
                placeholder="name@example.com"
              />
              {errorMessage}
              <button type="submit" className="btn btn-primary mt-5 min-h-12 w-full text-base">
                {he ? "המשך" : "Continue"}
              </button>
            </form>
          )}

          {step === "method" && (
            <>
              <ul className="divide-border border-border divide-y border-y">
                <li>
                  <MethodButton
                    icon={<Mail className="size-5" strokeWidth={1.75} aria-hidden />}
                    title={he ? "קוד חד־פעמי" : "One-time code"}
                    hint={
                      he
                        ? `נשלח קוד בן ${CODE_LENGTH} ספרות לדוא״ל`
                        : `We'll email you a ${CODE_LENGTH}-digit code`
                    }
                    onClick={() => void sendCode()}
                    disabled={isLoading}
                    trailing={
                      isLoading ? (
                        <Loader2 className="size-5 animate-spin" aria-hidden />
                      ) : (
                        <Arrow className="size-5" aria-hidden />
                      )
                    }
                  />
                </li>
                <li>
                  <MethodButton
                    icon={<KeyRound className="size-5" strokeWidth={1.75} aria-hidden />}
                    title={he ? "סיסמה" : "Password"}
                    hint={he ? "הסיסמה שבחרתם בהרשמה" : "The one you chose when registering"}
                    onClick={() => goTo("password")}
                    disabled={isLoading}
                    trailing={<Arrow className="size-5" aria-hidden />}
                  />
                </li>
              </ul>
              {errorMessage}
            </>
          )}

          {step === "password" && (
            <form onSubmit={(event) => void signInWithPassword(event)}>
              <input type="email" value={email} autoComplete="username" readOnly hidden />
              <PasswordField
                id="login-password"
                language={lang}
                label={he ? "סיסמה" : "Password"}
                value={password}
                onChange={setPassword}
                autoComplete="current-password"
              />
              {errorMessage}
              <button
                type="submit"
                disabled={isLoading}
                className="btn btn-primary mt-5 min-h-12 w-full text-base"
              >
                {isLoading && <Loader2 className="size-5 animate-spin" aria-hidden />}
                {t("signIn")}
              </button>
            </form>
          )}

          {step === "otp" && (
            <>
              <CodeInput
                id="login-code"
                label={he ? "הקוד מהדוא״ל" : "Code from the email"}
                value={code}
                onChange={setCode}
                onComplete={(entered) => void verifyCode(entered)}
                disabled={isLoading}
                errorId={error ? "login-error" : undefined}
              />
              {errorMessage}
              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => void sendCode()}
                  disabled={isLoading}
                  className="btn btn-secondary"
                >
                  {isLoading && <Loader2 className="size-4 animate-spin" aria-hidden />}
                  {he ? "שליחת קוד חדש" : "Send a new code"}
                </button>
              </div>
            </>
          )}
        </div>

        <div className="mt-4 text-sm">
          {step === "method" && (
            <button type="button" onClick={() => goTo("email")} className="text-link">
              {he ? "שינוי כתובת הדוא״ל" : "Change email address"}
            </button>
          )}
          {(step === "password" || step === "otp") && changeMethod}
        </div>

        {step === "email" && (
          <section className="mt-6">
            <h2 className="text-base">{he ? "עוד אין לכם חשבון?" : "No account yet?"}</h2>
            <p className="text-muted-foreground mt-1 text-sm">{t("guestOneSearch")}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link to="/register-form" className="btn btn-secondary">
                {he ? "הרשמה בטופס" : "Register with a form"}
              </Link>
              <Link to="/register" className="btn btn-secondary">
                {he ? "הרשמה בשיחה" : "Register by chat"}
              </Link>
            </div>
          </section>
        )}
      </div>
      <div className="bg-primary relative hidden overflow-hidden lg:block">
        <Shapes />
        <div className="flex h-full items-center justify-center p-10">
          <SpinningWheel className="w-full max-w-[32rem]" />
        </div>
      </div>
    </div>
  );
}

function MethodButton({
  icon,
  title,
  hint,
  trailing,
  ...props
}: {
  icon: React.ReactNode;
  title: string;
  hint: string;
  trailing: React.ReactNode;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      {...props}
      className="hover:text-primary flex w-full items-center gap-4 py-4 text-start disabled:opacity-60"
    >
      <span className="text-primary">{icon}</span>
      <span className="flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="text-muted-foreground block text-sm">{hint}</span>
      </span>
      <span className="text-muted-foreground">{trailing}</span>
    </button>
  );
}
