export function showSuccessToast(message: string): void {
  if (typeof window === 'undefined' || !message) return;
  window.dispatchEvent(new CustomEvent('app:toast', { detail: { message } }));
}
