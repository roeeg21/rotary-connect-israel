import { Link } from "@tanstack/react-router";

import { navItems } from "@/components/layout/AppHeader";
import { useI18n } from "@/lib/i18n";

export function SiteFooter() {
  const { t, lang } = useI18n();
  return (
    <footer className="bg-navy text-white mt-24">
      <div className="container-app py-12 lg:py-16">
        <div className="flex flex-col gap-10 md:flex-row md:justify-between">
          <p className="font-heading max-w-md text-3xl leading-tight font-semibold tracking-tight">
            {t("footerTagline")}
          </p>
          <ul className="grid grid-cols-2 gap-x-12 sm:flex">
            {navItems.map((item) => (
              <li key={item.to}>
                <Link
                  to={item.to}
                  className="focus-visible:outline-primary-foreground inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline"
                >
                  {t(item.key)}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-12 flex flex-col gap-2 border-t border-white/25 pt-6 text-sm sm:flex-row sm:justify-between">
          <div>
            <p className="font-semibold">{t("footerGovernor")}</p>
            <p>{t("footerDistrict")}</p>
          </div>
          <Link
            to="/privacy"
            className="focus-visible:outline-primary-foreground inline-flex min-h-11 items-center underline underline-offset-4"
          >
            {lang === "he" ? "הודעת פרטיות" : "Privacy notice"}
          </Link>
          <p>© {new Date().getFullYear()} Rotary Connect Israel</p>
        </div>
      </div>
    </footer>
  );
}
