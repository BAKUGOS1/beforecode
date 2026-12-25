/** An expected failure with a message that is safe to show to the user. */
export class BeforeCodeError extends Error {
  readonly code: string;
  readonly hint: string | undefined;

  constructor(code: string, message: string, hint?: string) {
    super(message);
    this.name = "BeforeCodeError";
    this.code = code;
    this.hint = hint;
  }
}
