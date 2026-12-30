import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, ArrowRight, Globe, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { Logo } from "@/components/brand/RotaryMark";
import {
  ChatContainer,
  ChatInput,
  DetailsList,
  ProgressIndicator,
  ReviewCard,
  type ChatInputHandle,
} from "@/components/chat";
import { FinishRegistration } from "@/components/registration/FinishRegistration";
import { PhotoPicker } from "@/components/registration/PhotoPicker";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useAppState } from "@/lib/app-state";
import { discardSession, editDetail, processMessage, resumeSession } from "@/lib/chat.functions";
import { messageText } from "@/lib/conversation";
import type { ConversationStateInput } from "@/lib/conversation-validation";
import { useI18n } from "@/lib/i18n";
import { createDraft } from "@/lib/registration.functions";
import { registrationProgress } from "@/lib/registration-details";
import { chatToRegistrationData } from "@/lib/registration-mapping";
import { useMediaQuery } from "@/lib/use-media-query";
import { useConversation, type ConversationServices } from "@/lib/useConversation";
import { useSpokenReplies } from "@/lib/useSpokenReplies";

export const Route = createFileRoute("/register")({
  head: () => ({
    meta: [
      { title: "הרשמה חכמה — Rotary Connect Israel" },
      {
        name: "description",
        content: "הצטרפו לרוטרי קונקט ישראל בשיחה פשוטה ונעימה עם העוזר החכם שלנו.",
      },
      { property: "og:title", content: "Smart Registration — Rotary Connect Israel" },
      {
        property: "og:description",
        content:
          "Join Rotary Connect Israel through a simple and friendly conversation with our AI assistant.",
      },
    ],
  }),
  component: RegisterChatPage,
});

const sendErrors: Record<string, [he: string, en: string]> = {
  rate_limited: [
    "נשלחו הרבה הודעות בזמן קצר. כדאי לחכות כמה דקות ולנסות שוב.",
    "Many messages were sent in a short time. Please wait a few minutes and try again.",
  ],
  network: [
    "ההודעה לא נשלחה. בדקו את החיבור לאינטרנט ונסו שוב.",
    "The message was not sent. Check your connection and try again.",
  ],
};
const otherSendError: [string, string] = [
  "ההודעה לא נשלחה. הטקסט נשמר, ואפשר לנסות שוב.",
  "The message was not sent. Your text is kept, so you can try again.",
];

function RegisterChatPage() {
  const navigate = useNavigate();
  const { signIn } = useAppState();
  const { lang, dir, toggleLang } = useI18n();
  const isRTL = lang === "he";
  const tr = (he: string, en: string) => (isRTL ? he : en);
  const isWide = useMediaQuery("(min-width: 1024px)");

  const processMessageFn = useServerFn(processMessage);
  const editDetailFn = useServerFn(editDetail);
  const resumeSessionFn = useServerFn(resumeSession);
  const discardSessionFn = useServerFn(discardSession);
  const createDraftFn = useServerFn(createDraft);
  const services = useMemo<ConversationServices>(
    () => ({
      send: (message, state) =>
        processMessageFn({ data: { message, state: state as ConversationStateInput } }),
      edit: (path, value, state) =>
        editDetailFn({ data: { path, value, state: state as ConversationStateInput } }),
      resume: () => resumeSessionFn(),
      discard: (sessionId) => discardSessionFn({ data: { sessionId } }),
    }),
    [processMessageFn, editDetailFn, resumeSessionFn, discardSessionFn],
  );

  const spoken = useSpokenReplies(lang);
  const [isFinishing, setIsFinishing] = useState(false);
  const chat = useConversation({
    language: lang,
    services,
    onConfirmed: () => setIsFinishing(true),
    onReply: (message) => {
      if (spoken.enabled) spoken.speak(messageText(message));
    },
  });
  const { state } = chat;

  const inputRef = useRef<ChatInputHandle>(null);
  const focusInputAfterClose = useRef(false);
  const [question, setQuestion] = useState<{ path: string; text: string }>();
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [editPath, setEditPath] = useState<string>();
  const [isPhotoOpen, setIsPhotoOpen] = useState(false);
  const [hasPhoto, setHasPhoto] = useState(false);
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);
  const [switchFailed, setSwitchFailed] = useState(false);

  const isReview = state.currentStage === "review" || state.currentStage === "completed";

  const send = (text: string) => {
    spoken.stop();
    void chat.send(text, question?.path);
    setQuestion(undefined);
  };
  const answerQuestion = (path: string, text: string) => {
    setQuestion({ path, text });
    if (isDetailsOpen) {
      focusInputAfterClose.current = true;
      setIsDetailsOpen(false);
    } else inputRef.current?.focus();
  };

  const openForm = async () => {
    setIsSwitching(true);
    setSwitchFailed(false);
    const result = await createDraftFn({
      data: { method: "form", initialData: chatToRegistrationData(state) },
    }).catch(() => undefined);
    setIsSwitching(false);
    // Only the draft's id goes into the address; the details stay on the server.
    if (result?.ok) {
      await navigate({ to: "/register-form", search: { draftId: result.data.id } });
    } else setSwitchFailed(true);
  };

  const details = {
    state,
    onEdit: chat.edit,
    onAnswer: answerQuestion,
    disabled: chat.isLoading,
    initialPath: editPath,
  };
  const detailsTitle = tr("הפרטים שלי", "My details");
  const pageStyle = {
    paddingTop: "env(safe-area-inset-top)",
    paddingBottom: "env(safe-area-inset-bottom)",
  };

  if (isFinishing) {
    const data = chatToRegistrationData(state);
    const backToDetails = (path?: string) => {
      setEditPath(path);
      setIsFinishing(false);
    };
    return (
      <div
        className="fixed inset-0 flex flex-col overflow-hidden bg-background"
        dir={dir}
        style={pageStyle}
      >
        <header className="shrink-0 bg-navy text-white [&_:focus-visible]:outline-white [&_button:hover]:bg-white/10 [&_button:hover]:text-white">
          <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => backToDetails()}
              aria-label={tr("חזרה לפרטים", "Back to details")}
            >
              {isRTL ? <ArrowRight className="size-5" /> : <ArrowLeft className="size-5" />}
            </Button>
            <Logo />
            <span className="size-11" aria-hidden />
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="container-narrow py-8">
            <h1 className="text-2xl font-semibold">
              {tr(
                `כמעט סיימנו, ${state.profile.firstName ?? ""}`,
                `Almost done, ${state.profile.firstName ?? ""}`,
              )}
            </h1>
            <div className="mt-6">
              <FinishRegistration
                language={lang}
                email={state.profile.email ?? ""}
                source={{ type: "chat", sessionId: state.sessionId }}
                hasFamily={!!data.spouse || !!data.children?.length}
                onEditEmail={() => backToDetails("profile.email")}
                onDone={(account) => {
                  chat.clear();
                  signIn({ ...account });
                  void navigate({ to: "/me" });
                }}
              />
            </div>
          </div>
        </main>
      </div>
    );
  }

  const error = chat.error && (sendErrors[chat.error] ?? otherSendError);
  return (
    <div
      className="fixed inset-0 flex flex-col overflow-hidden bg-background"
      dir={dir}
      style={pageStyle}
    >
      <header className="shrink-0 bg-navy text-white [&_:focus-visible]:outline-white [&_button:hover]:bg-white/10 [&_button:hover]:text-white">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate({ to: "/" })}
            aria-label={tr("חזרה", "Back")}
          >
            {isRTL ? <ArrowRight className="size-5" /> : <ArrowLeft className="size-5" />}
          </Button>
          <div className="flex items-center">
            <Logo />
            <h1 className="sr-only">{tr("הרשמה בשיחה", "Register by chat")}</h1>
          </div>
          <div className="flex items-center">
            {spoken.supported && (
              <Button
                variant="ghost"
                size="icon"
                onClick={spoken.toggle}
                aria-pressed={spoken.enabled}
                aria-label={tr("הקראת התשובות", "Read replies aloud")}
              >
                {spoken.enabled ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleLang}
              aria-label={tr("החלפת שפה", "Toggle language")}
            >
              <Globe className="size-5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsResetOpen(true)}
              aria-label={tr("התחלה מחדש", "Start over")}
            >
              <RotateCcw className="size-5" />
            </Button>
          </div>
        </div>
      </header>

      <div className="shrink-0">
        <ProgressIndicator
          progress={registrationProgress(state)}
          isRTL={isRTL}
          onOpenDetails={isWide || isReview ? undefined : () => setIsDetailsOpen(true)}
        />
      </div>

      <main className="mx-auto flex min-h-0 w-full max-w-5xl flex-1">
        <div className="min-w-0 flex-1">
          {chat.restoreFailed ? (
            <div role="alert" className="flex flex-col items-start gap-3 p-6">
              <p>
                {tr(
                  "לא הצלחנו לטעון את ההרשמה ששמרתם. הפרטים לא נמחקו.",
                  "We could not load your saved registration. Your details were not deleted.",
                )}
              </p>
              <button type="button" className="btn btn-primary" onClick={() => void chat.restore()}>
                {tr("ניסיון נוסף", "Try again")}
              </button>
            </div>
          ) : (
            <ChatContainer
              messages={chat.messages}
              quickReplies={isReview ? [] : chat.quickReplies}
              onQuickReplySelect={(reply) => send(reply.value)}
              isLoading={chat.isLoading || chat.isRestoring}
              isRTL={isRTL}
              footer={
                <>
                  {error && (
                    <div
                      role="alert"
                      className="flex flex-wrap items-center gap-x-4 border-t border-border bg-card px-4 py-1 text-sm"
                    >
                      <p className="me-auto font-medium text-destructive">{error[isRTL ? 0 : 1]}</p>
                      <button type="button" className="text-link" onClick={chat.retry}>
                        {tr("שליחה חוזרת", "Send again")}
                      </button>
                    </div>
                  )}
                  <ChatInput
                    ref={inputRef}
                    value={chat.draft}
                    onChange={chat.setDraft}
                    onSend={() => send(chat.draft)}
                    disabled={chat.isRestoring}
                    isLoading={chat.isLoading}
                    isRTL={isRTL}
                    question={question?.text}
                    onClearQuestion={() => setQuestion(undefined)}
                    onAddPhoto={() => setIsPhotoOpen(true)}
                  />
                </>
              }
            >
              {isReview && (
                <ReviewCard
                  key={editPath}
                  {...details}
                  hasPhoto={hasPhoto}
                  onAddPhoto={() => setIsPhotoOpen(true)}
                  onConfirm={() => send(tr("אישור הפרטים", "Confirm"))}
                />
              )}
            </ChatContainer>
          )}
        </div>
        {isWide && !isReview && (
          <aside
            aria-label={detailsTitle}
            className="relative w-80 shrink-0 overflow-y-auto border-s border-border bg-card p-5"
          >
            <h2 className="mb-4 text-base font-semibold">{detailsTitle}</h2>
            <DetailsList {...details} />
          </aside>
        )}
      </main>

      <div className="shrink-0 border-t border-border bg-surface text-center text-sm">
        {switchFailed && (
          <p role="alert" className="pt-2 font-medium text-destructive">
            {tr("לא הצלחנו לעבור לטופס. נסו שוב.", "We could not open the form. Please try again.")}
          </p>
        )}
        <button
          type="button"
          onClick={() => void openForm()}
          disabled={isSwitching || chat.isLoading}
          className="text-link disabled:opacity-50"
        >
          {tr("להרשמה בטופס במקום בשיחה", "Register with the form instead")}
        </button>
      </div>

      <Sheet open={isDetailsOpen} onOpenChange={setIsDetailsOpen}>
        <SheetContent
          side="bottom"
          dir={dir}
          aria-describedby={undefined}
          className="max-h-[85dvh] overflow-y-auto rounded-t-lg p-5"
          onCloseAutoFocus={(event) => {
            if (!focusInputAfterClose.current) return;
            focusInputAfterClose.current = false;
            event.preventDefault();
            inputRef.current?.focus();
          }}
        >
          <SheetHeader className="mb-4 pe-10">
            <SheetTitle>{detailsTitle}</SheetTitle>
          </SheetHeader>
          <DetailsList {...details} />
        </SheetContent>
      </Sheet>

      <Dialog open={isPhotoOpen} onOpenChange={setIsPhotoOpen}>
        <DialogContent dir={dir} className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{tr("תמונת פרופיל", "Profile photo")}</DialogTitle>
            <DialogDescription>
              {tr(
                "התמונה אינה חובה, ואפשר להחליף אותה בהמשך.",
                "Optional, and easy to change later.",
              )}
            </DialogDescription>
          </DialogHeader>
          <PhotoPicker language={lang} onChange={(photoUrl) => setHasPhoto(!!photoUrl)} />
        </DialogContent>
      </Dialog>

      <AlertDialog open={isResetOpen} onOpenChange={setIsResetOpen}>
        <AlertDialogContent dir={dir}>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("להתחיל מחדש?", "Start over?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr(
                "השיחה והפרטים שמסרתם יימחקו, ואי אפשר לשחזר אותם.",
                "This deletes the chat and the details you gave. It cannot be undone.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("ביטול", "Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                spoken.stop();
                setQuestion(undefined);
                setEditPath(undefined);
                setSwitchFailed(false);
                chat.reset();
              }}
            >
              {tr("מחיקה והתחלה מחדש", "Delete and start over")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
