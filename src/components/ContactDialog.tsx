import { Check, Copy, Mail, MessageCircle, Phone, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { PersonAvatar } from "@/components/PersonAvatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import type { ContactInfo } from "@/data/members";
import { useI18n } from "@/lib/i18n";
import { useMediaQuery } from "@/lib/use-media-query";

interface ContactDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  position?: string;
  company?: string;
  photo?: string | undefined;
  contactInfo?: ContactInfo | undefined;
}

export function ContactDialog({
  open,
  onOpenChange,
  name,
  position,
  company,
  photo,
  contactInfo: info,
}: ContactDialogProps) {
  const { t, dir } = useI18n();
  const wide = useMediaQuery("(min-width: 768px)");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const channels = [
    info?.email && {
      key: "email",
      icon: Mail,
      label: t("email"),
      value: info.email,
      href: `mailto:${info.email}`,
    },
    info?.phone && {
      key: "phone",
      icon: Phone,
      label: t("phone"),
      value: info.phone,
      href: `tel:${info.phone.replace(/[-\s]/g, "")}`,
    },
    info?.whatsapp && {
      key: "whatsapp",
      icon: MessageCircle,
      label: "WhatsApp",
      value: info.whatsapp,
      href: `https://wa.me/${info.whatsapp.replace(/[-\s+]/g, "").replace(/^0/, "972")}`,
      external: true,
    },
    info?.telegram && {
      key: "telegram",
      icon: Send,
      label: "Telegram",
      value: `@${info.telegram}`,
      href: `https://t.me/${info.telegram}`,
      external: true,
    },
  ].filter((c) => !!c);
  // The way this person prefers to be reached comes first
  channels.sort(
    (a, b) => Number(b.key === info?.preferredContact) - Number(a.key === info?.preferredContact),
  );

  async function copy(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success(t("copied"));
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      toast.error(t("copyFailed"));
    }
  }

  const Title = wide ? DialogTitle : DrawerTitle;
  const Description = wide ? DialogDescription : DrawerDescription;
  const content = (
    <>
      <DialogHeader>
        <div className="flex items-center gap-4 pe-8">
          <PersonAvatar name={name} photo={photo} />
          <div className="min-w-0 flex-1">
            <Title className="text-2xl leading-tight">{name}</Title>
            <Description className="mt-1">
              {position}
              {company && (
                <>
                  {", "}
                  <bdi>{company}</bdi>
                </>
              )}
            </Description>
          </div>
        </div>
      </DialogHeader>

      {channels.length === 0 ? (
        <p className="text-muted-foreground border-border border-t pt-4 text-sm">
          {t("noContact")}
        </p>
      ) : (
        <ul className="divide-border border-border divide-y border-t">
          {channels.map(({ key, icon: Icon, label, value, href, external }) => (
            <li key={key} className="flex items-center gap-1">
              <a
                href={href}
                target={external ? "_blank" : undefined}
                rel={external ? "noopener noreferrer" : undefined}
                className="group flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2"
              >
                <Icon className="text-primary size-5 shrink-0" strokeWidth={1.75} aria-hidden />
                <span className="min-w-0">
                  <span className="text-muted-foreground block text-xs">
                    {label}
                    {key === info?.preferredContact && ` (${t("preferred")})`}
                  </span>
                  <span className="block font-semibold break-all group-hover:underline">
                    <bdi dir="ltr">{value}</bdi>
                  </span>
                </span>
              </a>
              <button
                type="button"
                className="btn-icon"
                onClick={() => void copy(key, value)}
                aria-label={`${t("copy")}: ${label}`}
              >
                {copiedKey === key ? (
                  <Check className="text-success size-5" aria-hidden />
                ) : (
                  <Copy className="size-5" strokeWidth={1.75} aria-hidden />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );

  // On a phone the details open within thumb reach and can be flicked away
  return wide ? (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" dir={dir}>
        {content}
      </DialogContent>
    </Dialog>
  ) : (
    <Drawer open={open} onOpenChange={onOpenChange} shouldScaleBackground={false}>
      <DrawerContent dir={dir}>
        <div className="grid gap-4 overflow-y-auto p-5 pt-6">{content}</div>
      </DrawerContent>
    </Drawer>
  );
}
