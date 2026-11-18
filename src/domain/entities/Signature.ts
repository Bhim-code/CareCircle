/** A caregiver's initials and signature, which sign every record they make (from GET /me/signature). */
export interface Signature {
  /** The saved initials, or the ones suggested from the person's name before they have set any. */
  readonly initials: string;
  /** The saved signature, or null until it is set. */
  readonly signature: string | null;
  /** True once set: after that only a supervisor or manager can change it. */
  readonly locked: boolean;
}

/** What the person types to set them. */
export interface SignatureInput {
  readonly initials: string;
  readonly signature: string;
}
