import {
  AirStatus,
  AlertType,
  WatchStatus,
  type EpisodeAlert,
  type KdramaItem,
  type StoredWatchStatus,
  type UserDramaProgress,
} from '../types/kdrama';

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export function sanitizeId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  if (cleaned && ID_PATTERN.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}-${Date.now()}`;
}

export function clipStr(val: unknown, max: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, max);
}

export function clipInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function buildFirestoreProgressPayload(ownerId: string, progress: UserDramaProgress) {
  const allowedStatuses: StoredWatchStatus[] = [
    WatchStatus.TO_WATCH,
    WatchStatus.WATCHING,
    WatchStatus.COMPLETED,
    WatchStatus.PAUSED,
    WatchStatus.DROPPED,
  ];
  const status: StoredWatchStatus = allowedStatuses.includes(progress.status)
    ? progress.status
    : WatchStatus.TO_WATCH;
  const airStatus: AirStatus = Object.values(AirStatus).includes(progress.airStatus)
    ? progress.airStatus
    : AirStatus.ENDED;

  return {
    ownerId,
    dramaId: sanitizeId(progress.dramaId, 'drama'),
    title: clipStr(progress.title, 160, 'K-Drama'),
    originalTitle: clipStr(progress.originalTitle, 160, ''),
    status,
    isFavorite: Boolean(progress.isFavorite),
    notifyNewEpisodes: Boolean(progress.notifyNewEpisodes),
    episodesWatched: clipInt(progress.episodesWatched, 0, 300, 0),
    totalEpisodes: clipInt(progress.totalEpisodes, 0, 300, 16),
    rating: clipInt(progress.rating, 0, 5, 0),
    rewatchCount: clipInt(progress.rewatchCount, 0, 99, 0),
    completedAt: clipStr(progress.completedAt, 40, ''),
    personalNote: clipStr(progress.personalNote, 1000, ''),
    moodTag: clipStr(progress.moodTag, 40, ''),
    airStatus,
    nextEpisodeDate: clipStr(progress.nextEpisodeDate, 40, ''),
  };
}

export function buildFirestoreAlertPayload(ownerId: string, alert: EpisodeAlert) {
  const type: AlertType = Object.values(AlertType).includes(alert.type)
    ? alert.type
    : AlertType.NEW_EPISODE;

  return {
    ownerId,
    alertId: sanitizeId(alert.alertId, 'alert'),
    dramaId: sanitizeId(alert.dramaId, 'drama'),
    dramaTitle: clipStr(alert.dramaTitle, 160, 'Dramateque'),
    type,
    title: clipStr(alert.title, 140, 'Alerte'),
    message: clipStr(alert.message, 400, ''),
    episodeNumber: clipInt(alert.episodeNumber, 0, 300, 0),
    isRead: Boolean(alert.isRead),
    createdDate: clipStr(alert.createdDate, 40, new Date().toISOString()),
  };
}

export function buildFirestoreCatalogPayload(ownerId: string, item: KdramaItem) {
  const genres = Array.isArray(item.genres)
    ? item.genres.map((g) => clipStr(g, 32)).filter(Boolean).slice(0, 6)
    : ['Drame'];
  const cast = Array.isArray(item.cast)
    ? item.cast.map((c) => clipStr(c, 60)).filter(Boolean).slice(0, 6)
    : [];
  const airStatus: AirStatus = Object.values(AirStatus).includes(item.airStatus)
    ? item.airStatus
    : AirStatus.ENDED;

  return {
    ownerId,
    dramaId: sanitizeId(item.dramaId, 'drama'),
    title: clipStr(item.title, 160, 'K-Drama'),
    originalTitle: clipStr(item.originalTitle, 160, ''),
    year: clipInt(item.year, 1990, 2035, 2026),
    airStatus,
    totalEpisodes: clipInt(item.totalEpisodes, 1, 300, 16),
    releasedEpisodes: clipInt(item.releasedEpisodes, 0, 300, 0),
    episodeDuration: clipStr(item.episodeDuration, 30, '60 min'),
    airDay: clipStr(item.airDay, 40, 'À confirmer'),
    nextEpisodeDate: clipStr(item.nextEpisodeDate, 40, ''),
    platform: clipStr(item.platform, 60, 'Streaming'),
    network: clipStr(item.network, 60, 'tvN'),
    genres: genres.length ? genres : ['Drame'],
    cast,
    synopsis: clipStr(item.synopsis, 900, ''),
    communityRating: clipStr(item.communityRating, 12, ''),
    sourceUrl: clipStr(item.sourceUrl, 500, ''),
    sourceTitle: clipStr(item.sourceTitle, 120, ''),
    posterTheme: clipStr(item.posterTheme, 40, 'slate'),
    fetchedAt: clipStr(item.fetchedAt, 40, new Date().toISOString()),
  };
}
