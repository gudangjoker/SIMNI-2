/**
 * Custom Error Class for Database Access Layer (DAL)
 * Holds standardized error codes and target database paths for granular diagnostics.
 */
export class DalError extends Error {
  public code: string;
  public path: string;

  constructor(message: string, code: string, path: string, cause?: unknown) {
    super(message);
    this.name = 'DalError';
    this.code = code;
    this.path = path;
    if (cause) this.cause = cause;
  }
}
