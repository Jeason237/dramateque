import type { ThreeMonthEntry } from '../types/kdrama';

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function sendBrowserNotification(title: string, body: string): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  const options: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: `dramaliste-${Date.now()}`,
  };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then((registration) => registration.showNotification(title, options))
      .catch(() => {
        try {
          new Notification(title, options);
        } catch {
          // ignore unsupported direct Notification constructor
        }
      });
    return true;
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

export function isDailySyncDue(lastSyncAtIso: string): boolean {
  if (!lastSyncAtIso) return true;
  const last = new Date(lastSyncAtIso);
  if (Number.isNaN(last.getTime())) return true;
  const todayStr = new Date().toISOString().slice(0, 10);
  const lastStr = last.toISOString().slice(0, 10);
  return lastStr !== todayStr;
}

export function hoursUntilNextDailySync(lastSyncAtIso: string): number {
  if (!lastSyncAtIso) return 0;
  const last = new Date(lastSyncAtIso).getTime();
  if (!Number.isFinite(last)) return 0;
  const next = last + 24 * 60 * 60 * 1000;
  const diffHours = Math.ceil((next - Date.now()) / (60 * 60 * 1000));
  return Math.max(0, diffHours);
}

export function getThreeMonthWindow(referenceDate = new Date()): ThreeMonthEntry[] {
  const fmt = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: 'numeric' });
  const build = (offset: number, role: ThreeMonthEntry['role'], roleLabel: string): ThreeMonthEntry => {
    const d = new Date(Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth() + offset, 15));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const rawLabel = fmt.format(d);
    const label = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
    return { key: `${y}-${m}`, label, role, roleLabel };
  };
  return [
    build(-1, 'past', 'Passé'),
    build(0, 'current', 'Présent'),
    build(1, 'future', 'Futur'),
  ];
}

export function formatShortFrenchDate(isoDate: string): string {
  if (!isoDate) return '';
  const d = new Date(isoDate.length === 10 ? `${isoDate}T12:00:00Z` : isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDayMonthFrench(isoDate: string): string {
  if (!isoDate) return '';
  const d = new Date(isoDate.length === 10 ? `${isoDate}T12:00:00Z` : isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
  }).format(d);
}

export function formatRelativeFrench(isoDate: string): string {
  if (!isoDate) return '';
  const ts = new Date(isoDate).getTime();
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 60) return "À l'instant";
  if (diffSec < 3600) return `Il y a ${Math.floor(diffSec / 60)} min`;
  if (diffSec < 86400) return `Il y a ${Math.floor(diffSec / 3600)} h`;
  const days = Math.floor(diffSec / 86400);
  if (days === 1) return 'Hier';
  if (days < 30) return `Il y a ${days} j`;
  return formatShortFrenchDate(isoDate);
}
