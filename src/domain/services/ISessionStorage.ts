/**
 * Where the login session is kept between app launches.
 * A small key-value store for the signed-in session (the tokens).
 */
export interface ISessionStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}
