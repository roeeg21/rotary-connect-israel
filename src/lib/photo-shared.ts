/** What the page and the server both need to know about profile photos. */
export const MIN_PHOTO_SIDE = 200;

/** Whether a photo belongs to an unfinished registration or to the signed-in person's account. */
export type PhotoTarget = "registration" | "account";

export type SavedPhoto = { id: string; url: string; savedTo: PhotoTarget };

export const photoUrl = (id: string) => `/api/photos/${id}`;
