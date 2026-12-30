/** CONTRACT STUB: the photo work owns this file and replaces it. The props must stay. */
export type PhotoPickerProps = {
  language: "he" | "en";
  target?: "registration" | "account" | undefined;
  /** Called with the address of the saved photo, or null after it was removed. */
  onChange?: ((photoUrl: string | null) => void) | undefined;
};

export function PhotoPicker(_props: PhotoPickerProps) {
  return null;
}
