import { z } from 'zod';

export type ActionSuccess<T> = {
  success: true;
  data: T;
  error?: never;
  issues?: never;
};

export type ActionFailure = {
  success: false;
  data?: never;
  error: string;
  issues?: z.ZodIssue[];
};

export type ActionResponse<T> = ActionSuccess<T> | ActionFailure;

/**
 * Standard Safe Action Pattern (Audit 1 - Pilar 2: Integritas Tipe & Keamanan Runtime)
 * Guarantees zero unhandled exceptions, strict Zod runtime validation, and uniform response envelopes.
 */
export function createSafeAction<TInput, TOutput>(
  schema: z.ZodType<TInput>,
  handler: (validatedInput: TInput) => Promise<TOutput> | TOutput
): (rawInput: unknown) => Promise<ActionResponse<TOutput>> {
  return async (rawInput: unknown): Promise<ActionResponse<TOutput>> => {
    try {
      const parsed = schema.safeParse(rawInput);
      if (!parsed.success) {
        return {
          success: false,
          error: 'Validasi data gagal: format atau konten masukan tidak sesuai.',
          issues: parsed.error.issues
        };
      }
      const data = await handler(parsed.data);
      return {
        success: true,
        data
      };
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : 'Terjadi kegagalan pemrosesan aksi.';
      return {
        success: false,
        error: errorMsg
      };
    }
  };
}
