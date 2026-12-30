import { createFileRoute } from "@tanstack/react-router";

import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "הודעת פרטיות | Rotary Connect Israel" },
      { name: "description", content: "איזה מידע נשמר ברוטרי קונקט, מי רואה אותו ואיך מוחקים." },
    ],
  }),
  component: PrivacyPage,
});

// Describes what the software really does. Change it together with the code.
const SECTIONS = [
  {
    title: { he: "מה נשמר", en: "What we keep" },
    body: {
      he: "הפרטים שמסרתם בהרשמה, תמונת הפרופיל אם הוספתם, ובחירות הפרטיות שלכם. הסיסמה נשמרת מוצפנת בצורה שאינה מאפשרת לקרוא אותה. הרשמה שלא הושלמה נמחקת אחרי 30 יום.",
      en: "The details you gave when registering, your profile photo if you added one, and your privacy choices. Your password is stored in a form that can't be read back. Unfinished registrations are deleted after 30 days.",
    },
  },
  {
    title: { he: "מי רואה אתכם", en: "Who can see you" },
    body: {
      he: "רק מי שמחובר לחשבון, ורק אם בחרתם להופיע בחיפוש. דוא״ל, טלפון ופרטי משפחה מוצגים רק אם אישרתם כל אחד מהם. תאריך לידה ושירות צבאי אינם מוצגים לאחרים.",
      en: "Only people who are signed in, and only if you chose to appear in search. Your email, phone and family details are shown only if you allowed each one. Your date of birth and military service are not shown to others.",
    },
  },
  {
    title: { he: "בינה מלאכותית", en: "Artificial intelligence" },
    body: {
      he: "בהרשמה בשיחה, ההודעות שלכם נשלחות לשירות בינה מלאכותית חיצוני כדי להבין אילו פרטים מסרתם. גם שאילתות חיפוש עשויות להישלח אליו. אל תכתבו שם סיסמאות או מספרי תעודה. מי שמעדיפים אחרת יכולים להירשם בטופס.",
      en: "When you register by chat, your messages go to an outside AI service that works out which details you gave. Search queries may be sent to it too. Don't write passwords or ID numbers there. If you prefer, register with the form instead.",
    },
  },
  {
    title: { he: "הקלטות קול", en: "Voice recordings" },
    body: {
      he: "המיקרופון נפתח רק כשאתם לוחצים עליו. הדיבור הופך לטקסט באמצעות שירות הדיבור של הדפדפן או שירות הבינה המלאכותית, ואנחנו לא שומרים את ההקלטה.",
      en: "The microphone opens only when you press it. Speech is turned into text by your browser's speech service or by the AI service, and we don't keep the recording.",
    },
  },
  {
    title: { he: "שינוי ומחיקה", en: "Changing and deleting" },
    body: {
      he: "בדף הפרופיל שלי אפשר לעדכן פרטים, לשנות מי רואה מה, ולמחוק את החשבון עם כל הפרטים והתמונה.",
      en: "In My profile you can update your details, change who sees what, and delete your account together with its details and photo.",
    },
  },
] as const;

function PrivacyPage() {
  const { lang } = useI18n();
  return (
    <div className="container-app pt-10 lg:pt-16">
      <h1 className="page-title">{lang === "he" ? "הודעת פרטיות" : "Privacy notice"}</h1>
      <div className="mt-8 max-w-2xl space-y-8">
        {SECTIONS.map((section) => (
          <section key={section.title.en}>
            <h2 className="text-xl">{section.title[lang]}</h2>
            <p className="mt-2 leading-relaxed">{section.body[lang]}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
