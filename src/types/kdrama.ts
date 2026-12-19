export enum AirStatus {
  ONGOING = 'ongoing',
  UPCOMING = 'upcoming',
  ENDED = 'ended',
}

export enum WatchStatus {
  NONE = 'none',
  TO_WATCH = 'to_watch',
  WATCHING = 'watching',
  COMPLETED = 'completed',
  PAUSED = 'paused',
  DROPPED = 'dropped',
}

export type StoredWatchStatus = Exclude<WatchStatus, WatchStatus.NONE>;

export enum AlertType {
  NEW_EPISODE = 'new_episode',
  UPCOMING_RELEASE = 'upcoming_release',
  AI_SYNC = 'ai_sync',
  COMPLETED_MILESTONE = 'completed_milestone',
}

export type PosterTheme = 'jeju' | 'melodrama' | 'palace' | 'youth' | 'thriller' | 'noir' | 'crimson' | 'slate';

export interface GroundedSource {
  url: string;
  title?: string;
}

export interface EpisodeAirdate {
  number: number;
  airdate: string;
  title?: string;
}

export interface MonthEvent {
  month: string; // YYYY-MM
  episodesCount: number;
  firstAirdate: string;
  lastAirdate: string;
}

export interface ThreeMonthEntry {
  key: string; // YYYY-MM
  label: string; // ex: Déc. 2026
  role: 'past' | 'current' | 'future';
  roleLabel: string; // Passé | Présent | Futur
}

export interface CastMember {
  name: string;
  character?: string;
  imageUrl?: string;
}

export interface KdramaItem {
  dramaId: string;
  showId?: number;
  title: string;
  originalTitle: string;
  alternateTitles?: string[];
  year: number;
  airStatus: AirStatus;
  totalEpisodes: number;
  releasedEpisodes: number;
  episodeDuration: string;
  airDay: string;
  nextEpisodeDate: string;
  platform: string;
  network: string;
  genres: string[];
  cast: string[];
  castDetails?: CastMember[];
  synopsis: string;
  summaryEn?: string;
  synopsisLang?: 'fr' | 'en';
  communityRating: string;
  sourceUrl: string;
  sourceTitle: string;
  posterTheme: PosterTheme;
  imageUrl?: string;
  fetchedAt: string;
  episodeAirdates?: EpisodeAirdate[];
  premiereDate?: string;
  premiereMonth?: string;
  activeMonths?: string[];
  monthEvents?: MonthEvent[];
}

export interface UserDramaProgress {
  dramaId: string;
  title: string;
  originalTitle: string;
  status: StoredWatchStatus;
  isFavorite: boolean;
  notifyNewEpisodes: boolean;
  episodesWatched: number;
  totalEpisodes: number;
  rating: number;
  rewatchCount: number;
  completedAt: string;
  personalNote: string;
  moodTag: string;
  airStatus: AirStatus;
  nextEpisodeDate: string;
}

export interface EpisodeAlert {
  alertId: string;
  dramaId: string;
  dramaTitle: string;
  type: AlertType;
  title: string;
  message: string;
  episodeNumber: number;
  isRead: boolean;
  createdDate: string;
}

export interface UserPreferences {
  browserNotificationsEnabled: boolean;
  syncIntervalDays: number;
  lastCatalogSyncAt: string;
}

export type ActiveTab = 'discover' | 'favorites' | 'watched' | 'alerts';
