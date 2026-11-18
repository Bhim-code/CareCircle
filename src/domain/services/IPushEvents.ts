/** The words of a notification from the server. */
export interface PushContent {
  readonly title?: string | null;
  readonly body?: string | null;
}

/** What happens on the phone when a notification from the server arrives. */
export interface IPushEvents {
  /**
   * Calls `listener` when the person taps a notification from the server, including the one
   * that opened the app. Returns a function that stops listening.
   */
  onTap(listener: (content: PushContent) => void): () => void;
  /**
   * Calls `listener` when a notification from the server arrives while the app is open.
   * Returns a function that stops listening.
   */
  onReceive(listener: (content: PushContent) => void): () => void;
}
