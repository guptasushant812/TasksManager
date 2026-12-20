export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastPayload {
  message: string;
  variant?: ToastVariant;
  durationMs?: number;
}

export function showToast(message: string, variant: ToastVariant = 'success', durationMs?: number): void {
  if (typeof window === 'undefined' || !message) return;
  window.dispatchEvent(
    new CustomEvent<ToastPayload>('app:toast', {
      detail: { message, variant, durationMs },
    })
  );
}

export function showSuccessToast(message: string): void {
  showToast(message, 'success');
}

export function showErrorToast(message: string): void {
  showToast(message, 'error', 4500);
}

export function showInfoToast(message: string): void {
  showToast(message, 'info');
}
