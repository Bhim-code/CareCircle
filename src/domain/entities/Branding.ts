/** What the server says CareCircle itself looks like (GET /branding). */
export interface Branding {
  /** The wide logo with the name, as an absolute address. It changes whenever the image changes. */
  readonly logoUri: string;
}
