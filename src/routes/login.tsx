import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, KeyRound, Loader2, Mail } from "lucide-react";
import { useState, useRef, useEffect } from "react";

import { PeopleWheel } from "@/components/brand/PeopleWheel";
import { Shapes } from "@/components/brand/Shapes";
import { useAppState } from "@/lib/app-state";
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

  // Form state
  const [step, setStep] = useState<LoginStep>("email");
  const [email, setEmail] = useState("");
  const [sessionKey, setSessionKey] = useState("");
  const [otpDigits, setOtpDigits] = useState(["", "", "", ""]);
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  // OTP input refs
  const otpRefs = [
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
  ];

  const he = lang === "he";
  const Arrow = dir === "rtl" ? ChevronLeft : ChevronRight;

  // Focus first OTP input when step changes to OTP
  useEffect(() => {
    if (step === "otp") {
      otpRefs[0].current?.focus();
    }
  }, [step]);

  // Handle email submission - go to method selection
  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setStep("method");
  };

  // Handle selecting OTP method
  const handleSelectOtp = async () => {
    setError("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      const data = await response.json();

      if (!data.success) {
        setError(data.error || (he ? "שגיאה בשליחת הקוד" : "Failed to send code"));
        return;
      }

      setSessionKey(data.sessionKey);
      setStep("otp");
    } catch {
      setError(he ? "שגיאה בשליחת הקוד. נסו שוב." : "Failed to send code. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  // Handle selecting password method
  const handleSelectPassword = () => {
    setError("");
    setStep("password");
  };

  // Handle password submission
  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/verify-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = await response.json();

      if (!data.success) {
        setError(data.error || (he ? "סיסמה שגויה" : "Invalid password"));
        return;
      }

      // Success! Set account and navigate
      signIn({
        onboarded: true,
        firstName: data.user?.firstName || "",
        lastName: data.user?.lastName || "",
        email: data.email || email,
        club: data.user?.club || "",
      });

      void navigate({ to: "/" });
    } catch {
      setError(he ? "שגיאה בכניסה. נסו שוב." : "Failed to sign in. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  // Handle OTP digit input
  const handleOtpChange = (index: number, value: string) => {
    // Only allow digits
    const digit = value.replace(/\D/g, "").slice(-1);

    const newDigits = [...otpDigits];
    newDigits[index] = digit;
    setOtpDigits(newDigits);
    setError("");

    // Auto-advance to next input
    if (digit && index < 3) {
      otpRefs[index + 1].current?.focus();
    }

    // Auto-submit when all digits are entered
    if (digit && index === 3) {
      const fullCode = [...newDigits.slice(0, 3), digit].join("");
      if (fullCode.length === 4) {
        void verifyOtp(fullCode);
      }
    }
  };

  // Handle OTP backspace
  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !otpDigits[index] && index > 0) {
      otpRefs[index - 1].current?.focus();
    }
  };

  // Handle OTP paste
  const handleOtpPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 4);
    if (pasted.length === 4) {
      const digits = pasted.split("");
      setOtpDigits(digits);
      otpRefs[3].current?.focus();
      void verifyOtp(pasted);
    }
  };

  // Verify OTP
  const verifyOtp = async (code: string) => {
    setError("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionKey, code }),
      });

      const data = await response.json();

      if (!data.success) {
        setError(data.error || (he ? "קוד שגוי" : "Invalid code"));
        // Clear OTP on error
        setOtpDigits(["", "", "", ""]);
        otpRefs[0].current?.focus();
        return;
      }

      // Success! Set account and navigate
      signIn({
        onboarded: false,
        firstName: "",
        lastName: "",
        email: data.email,
        club: "",
      });

      // Navigate to registration to complete profile
      void navigate({ to: "/register-form" });
    } catch {
      setError(he ? "שגיאה באימות הקוד. נסו שוב." : "Failed to verify code. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  // Resend OTP
  const handleResend = async () => {
    setError("");
    setIsLoading(true);
    setOtpDigits(["", "", "", ""]);

    try {
      const response = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      const data = await response.json();

      if (!data.success) {
        setError(data.error || (he ? "שגיאה בשליחת הקוד" : "Failed to send code"));
        return;
      }

      setSessionKey(data.sessionKey);
      otpRefs[0].current?.focus();
    } catch {
      setError(he ? "שגיאה בשליחת הקוד. נסו שוב." : "Failed to send code. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  // Go back to email step
  const handleBackToEmail = () => {
    setStep("email");
    setOtpDigits(["", "", "", ""]);
    setPassword("");
    setError("");
  };

  // Go back to method selection
  const handleBackToMethod = () => {
    setStep("method");
    setOtpDigits(["", "", "", ""]);
    setPassword("");
    setError("");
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
    <button type="button" onClick={handleBackToMethod} disabled={isLoading} className="text-link">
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
                ? "שלחנו קוד בן 4 ספרות אל"
                : "We sent a 4-digit code to"
              : he
                ? "החשבון של"
                : "Account:"}{" "}
            <bdi className="text-foreground font-semibold">{email}</bdi>
          </p>
        )}

        <div className="mt-8">
          {step === "email" && (
            <form onSubmit={handleEmailSubmit}>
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
                    hint={he ? "נשלח קוד בן 4 ספרות לדוא״ל" : "We'll email you a 4-digit code"}
                    onClick={() => void handleSelectOtp()}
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
                    onClick={handleSelectPassword}
                    disabled={isLoading}
                    trailing={<Arrow className="size-5" aria-hidden />}
                  />
                </li>
              </ul>
              {errorMessage}
            </>
          )}

          {step === "password" && (
            <form onSubmit={handlePasswordSubmit}>
              <label htmlFor="login-password" className="field-label">
                {he ? "סיסמה" : "Password"}
              </label>
              <input
                id="login-password"
                type="password"
                required
                autoFocus
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError("");
                }}
                aria-invalid={!!error}
                aria-describedby={error ? "login-error" : undefined}
                className="field mt-1.5 h-12"
                disabled={isLoading}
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
              <div
                className="flex justify-center gap-3"
                dir="ltr"
                role="group"
                aria-label={titles.otp}
              >
                {otpDigits.map((digit, index) => (
                  <input
                    key={index}
                    ref={otpRefs[index]}
                    type="text"
                    inputMode="numeric"
                    autoComplete={index === 0 ? "one-time-code" : "off"}
                    aria-label={he ? `ספרה ${index + 1} מתוך 4` : `Digit ${index + 1} of 4`}
                    maxLength={1}
                    value={digit}
                    onChange={(e) => handleOtpChange(index, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(index, e)}
                    onPaste={index === 0 ? handleOtpPaste : undefined}
                    disabled={isLoading}
                    className="field h-14 w-14 px-0 text-center text-2xl font-bold"
                  />
                ))}
              </div>
              {errorMessage}
              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => void handleResend()}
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
            <button type="button" onClick={handleBackToEmail} className="text-link">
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
          <PeopleWheel details={false} className="w-full max-w-[36rem]" />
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
