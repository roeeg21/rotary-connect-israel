import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useLocation,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { AppHeader } from "@/components/layout/AppHeader";
import { BottomNav } from "@/components/layout/BottomNav";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { AppStateProvider } from "@/lib/app-state";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { Toaster } from "@/components/ui/sonner";

// These two can render outside the language provider, so they carry both languages.
function NotFoundComponent() {
  return (
    <div className="container-app py-16">
      <h1 className="text-2xl sm:text-3xl">הדף לא נמצא</h1>
      <p className="mt-2">ייתכן שהקישור השתנה או שהפרופיל כבר לא ברשת.</p>
      <p className="text-muted-foreground mt-4 text-sm" lang="en" dir="ltr">
        Page not found. The link may have changed, or the profile is no longer in the network.
      </p>
      <Link to="/" className="btn btn-primary mt-6">
        לחיפוש / Search
      </Link>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="container-app py-16">
      <h1 className="text-2xl sm:text-3xl">הדף לא נטען</h1>
      <p className="mt-2">משהו השתבש אצלנו. נסו לטעון שוב, או חזרו לדף הבית.</p>
      <p className="text-muted-foreground mt-4 text-sm" lang="en" dir="ltr">
        This page didn't load. Try again, or go back to the home page.
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            void router.invalidate();
            reset();
          }}
          className="btn btn-primary"
        >
          לנסות שוב / Try again
        </button>
        <a href="/" className="btn btn-secondary">
          לדף הבית / Home
        </a>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "Rotary Connect Israel" },
      {
        name: "description",
        content:
          "רשת הקשרים המקצועית של רוטרי ישראל — חיפוש אנשים, חברות ותחומי מומחיות בקהילת רוטרי.",
      },
      { name: "author", content: "Rotary Israel District 2490" },
      { property: "og:title", content: "Rotary Connect Israel" },
      { property: "og:description", content: "Your Rotary network. One search away." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      // PWA meta tags
      { name: "theme-color", content: "#17458F" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "Rotary IL" },
      { name: "application-name", content: "Rotary Connect Israel" },
      { name: "msapplication-TileColor", content: "#17458F" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Heebo:wght@400;500;600;700;800&family=Open+Sans:wght@400;500;600;700;800&display=swap",
      },
      { rel: "icon", href: "/app_logo.png", type: "image/png" },
      { rel: "manifest", href: "/manifest.json" },
      { rel: "apple-touch-icon", href: "/app_logo.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', () => {
                  navigator.serviceWorker.register('/sw.js')
                    .then(reg => console.log('SW registered'))
                    .catch(err => console.log('SW registration failed:', err));
                });
              }
            `,
          }}
        />
      </body>
    </html>
  );
}

function SkipLink() {
  const { t } = useI18n();
  return (
    <a
      href="#main"
      className="btn btn-primary sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-2 focus:z-50 focus:px-5"
    >
      {t("skipToContent")}
    </a>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const location = useLocation();

  // Only the chat fills the screen; the form at /register-form keeps the header and menu
  const isFullscreen = location.pathname.replace(/\/$/, "") === "/register";

  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <AppStateProvider>
          {isFullscreen ? (
            // Full-screen layout for chat/registration pages
            <Outlet />
          ) : (
            // Standard layout with header/footer
            <div className="flex min-h-dvh flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
              <SkipLink />
              <AppHeader />
              {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
              <main id="main" tabIndex={-1} className="flex-1 outline-none">
                <Outlet />
              </main>
              <SiteFooter />
              <BottomNav />
            </div>
          )}
          <Toaster position="top-center" />
        </AppStateProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
