export const LIMITS = {
  gameId: 60,
  messageText: 2000,
  attachmentName: 160,
  ratingFeedback: 500,
} as const;

export function clampText(value: string, max: number): string {
  return value.trim().slice(0, max);
}

export function formatShortTimeBn(timestamp?: number | null): string {
  if (!timestamp) return '';
  return new Date(timestamp).toLocaleTimeString('bn-BD', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDateBn(timestamp?: number | null): string {
  const date = timestamp ? new Date(timestamp) : new Date();
  return date.toLocaleDateString('bn-BD', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}
