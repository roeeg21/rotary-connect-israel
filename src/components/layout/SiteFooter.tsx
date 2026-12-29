import { RotaryWheel } from "@/components/brand/RotaryMark";
import { useI18n } from "@/lib/i18n";

export function SiteFooter() {
  const { t } = useI18n();
  return (
    <footer className="border-border mt-16 border-t">
      <div className="container-app flex flex-col gap-4 py-8 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <RotaryWheel className="size-7" />
          <div>
            <p className="text-sm font-semibold">{t("footerGovernor")}</p>
            <p className="text-muted-foreground text-xs">{t("footerDistrict")}</p>
          </div>
        </div>
        <p className="text-muted-foreground text-xs">
          © {new Date().getFullYear()} Rotary Connect Israel
        </p>
      </div>
    </footer>
  );
}
