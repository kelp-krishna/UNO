import { Injectable, isDevMode } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class LoggerService {
  info(context: string, message: string, data?: unknown): void {
    if (isDevMode()) {
      console.info(`[${context}] ${message}`, data ?? '');
    }
  }

  warn(context: string, message: string, data?: unknown): void {
    if (isDevMode()) {
      console.warn(`[${context}] ${message}`, data ?? '');
    }
  }

  error(context: string, message: string, err?: unknown): void {
    if (isDevMode()) {
      console.error(`[${context}] ${message}`, err ?? '');
    }
  }
}
