/** What the server says changed, for example "notification" or "roles". */
export type LiveTopic = string;

/**
 * A live line to the server. While it is open the server tells the app when something changed, so
 * the app can load it again at once instead of waiting for the next check.
 */
export interface ILiveUpdates {
  /**
   * Opens the line and keeps it open, reconnecting by itself. `onChange` runs with the topics the
   * server named. Returns a function that closes the line for good.
   */
  connect(onChange: (topics: readonly LiveTopic[]) => void): () => void;
}
