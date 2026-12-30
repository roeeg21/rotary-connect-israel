/** CONTRACT STUB: the voice work owns this file and replaces it. The props must stay. */
export type VoiceInputProps = {
  language: "he" | "en";
  disabled?: boolean | undefined;
  /** Text the person may still edit before sending. */
  onTranscript: (text: string) => void;
  /** True from pressing the microphone until the transcript arrives or recording is cancelled. */
  onActiveChange?: ((active: boolean) => void) | undefined;
};

export function VoiceInput(_props: VoiceInputProps) {
  return null;
}
