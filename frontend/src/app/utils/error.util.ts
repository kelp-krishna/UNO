import { HttpErrorResponse } from '@angular/common/http';

export function extractHttpErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse) {
    const body = err.error as { message?: string | string[] } | null;
    if (Array.isArray(body?.message) && body.message.length > 0) {
      return body.message.join(', ');
    }
    if (typeof body?.message === 'string' && body.message.trim().length > 0) {
      return body.message;
    }
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}
