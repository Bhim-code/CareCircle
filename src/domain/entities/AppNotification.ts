/** One message the server keeps for the signed-in person (GET /notifications). */
export interface AppNotification {
  readonly id: string;
  /** The backend's short code, for example "permissions.changed". */
  readonly kind: string;
  readonly title: string;
  readonly body: string;
  /** Who it is about, when it is about a person (for example the caregiver whose permissions changed). */
  readonly aboutUserId?: string;
  /** Who did the thing it tells about, when known. */
  readonly actorName?: string;
  /** When it was made, as an ISO date and time. */
  readonly createdAt: string;
  /** When the person read it, as an ISO date and time. Null while it is unread. */
  readonly readAt: string | null;
}

/** The newest notifications and how many of all of them are still unread. */
export interface NotificationList {
  readonly unread: number;
  /** Newest first. */
  readonly items: readonly AppNotification[];
}
