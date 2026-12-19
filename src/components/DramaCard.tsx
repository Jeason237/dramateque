import { Bell, BellRing, Check, Heart, Star } from 'lucide-react';
import { AirStatus, WatchStatus, type KdramaItem, type UserDramaProgress } from '../types/kdrama';
import { formatDayMonthFrench } from '../utils/notifications';
import { DramaPoster } from './DramaPoster';

interface DramaCardProps {
  drama: KdramaItem;
  progress?: UserDramaProgress;
  onSelect: (drama: KdramaItem) => void;
  onToggleFavorite: (drama: KdramaItem) => void;
  onToggleNotify: (drama: KdramaItem) => void;
}

const AIR_STATUS_LABEL: Record<AirStatus, string> = {
  [AirStatus.ONGOING]: 'En cours',
  [AirStatus.UPCOMING]: 'À venir',
  [AirStatus.ENDED]: 'Terminé',
};

const WATCH_STATUS_LABEL: Record<string, string> = {
  [WatchStatus.TO_WATCH]: 'À voir',
  [WatchStatus.WATCHING]: 'En cours',
  [WatchStatus.COMPLETED]: 'Déjà vu',
  [WatchStatus.PAUSED]: 'En pause',
  [WatchStatus.DROPPED]: 'Abandonné',
};

export function DramaCard({
  drama,
  progress,
  onSelect,
  onToggleFavorite,
  onToggleNotify,
}: DramaCardProps) {
  const isFav = Boolean(progress?.isFavorite);
  const isNotifying = Boolean(progress?.notifyNewEpisodes);
  const releasedCount = Math.max(0, Math.min(drama.totalEpisodes, drama.releasedEpisodes));
  const watchedCount = Math.min(releasedCount, progress?.episodesWatched ?? 0);
  const allReleased = releasedCount >= drama.totalEpisodes && drama.totalEpisodes > 0;
  const isCompleted = allReleased && progress?.status === WatchStatus.COMPLETED;
  const watchedPct =
    drama.totalEpisodes > 0 ? Math.min(100, Math.round((watchedCount / drama.totalEpisodes) * 100)) : 0;
  const releasedPct =
    drama.totalEpisodes > 0 ? Math.min(100, Math.round((releasedCount / drama.totalEpisodes) * 100)) : 0;

  return (
    <article className="group flex flex-col bg-[#161922] border border-white/[0.07] rounded-2xl overflow-hidden transition-colors duration-200 hover:border-white/[0.16]">
      <div className="relative">
        <button
          type="button"
          onClick={() => onSelect(drama)}
          className="block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E04F5F]"
          aria-label={`Ouvrir la fiche de ${drama.title}`}
        >
          <DramaPoster drama={drama} />
        </button>

        {/* Quick thumb-zone affordance buttons (min 44px touch target) */}
        <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5 z-20">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleNotify(drama);
            }}
            aria-label={isNotifying ? 'Désactiver les alertes épisodes' : 'Activer les alertes épisodes'}
            aria-pressed={isNotifying}
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full backdrop-blur-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E04F5F] ${
              isNotifying
                ? 'bg-[#E04F5F]/90 text-white'
                : 'bg-[#0E1015]/60 text-white/80 hover:text-white hover:bg-[#0E1015]/80'
            }`}
          >
            {isNotifying ? <BellRing className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(drama);
            }}
            aria-label={isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
            aria-pressed={isFav}
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full backdrop-blur-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E04F5F] ${
              isFav
                ? 'bg-[#E04F5F] text-white'
                : 'bg-[#0E1015]/60 text-white/80 hover:text-white hover:bg-[#0E1015]/80'
            }`}
          >
            <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
          </button>
        </div>
      </div>

      {/* Organized unboxed metadata (zero pill clutter) */}
      <button
        type="button"
        onClick={() => onSelect(drama)}
        className="flex flex-1 flex-col p-3.5 sm:p-4 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E04F5F]"
      >
        <div className="flex items-center justify-between gap-2 text-[12px] text-[#9CA3B4] mb-1">
          <span className="truncate">
            {drama.airStatus === AirStatus.ONGOING ? (
              <span className="text-[#E04F5F] font-medium">{AIR_STATUS_LABEL[drama.airStatus]}</span>
            ) : drama.airStatus === AirStatus.UPCOMING ? (
              <span className="text-[#D9A441] font-medium">{AIR_STATUS_LABEL[drama.airStatus]}</span>
            ) : (
              <span>{AIR_STATUS_LABEL[drama.airStatus]}</span>
            )}
            <span aria-hidden="true"> · </span>
            <span className="font-mono tabular-nums">
              {releasedCount === 0 && drama.nextEpisodeDate
                ? formatDayMonthFrench(drama.nextEpisodeDate)
                : drama.year}
            </span>
          </span>
          {drama.communityRating && /\d/.test(drama.communityRating) ? (
            <span className="inline-flex items-center gap-1 text-[#D9A441] font-mono tabular-nums shrink-0">
              <Star className="w-3 h-3 fill-current" />
              {drama.communityRating.replace('/10', '')}
            </span>
          ) : null}
        </div>

        <h3 className="font-display text-[15px] sm:text-base font-semibold text-[#F4F4F6] leading-snug line-clamp-1">
          {drama.title}
        </h3>

        <p className="mt-1 text-[12px] text-[#9CA3B4] line-clamp-1">
          {drama.genres.slice(0, 2).join(' · ')}
          <span aria-hidden="true"> · </span>
          {drama.platform}
        </p>

        <div className="mt-auto pt-3 flex flex-col gap-1.5 w-full">
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="text-[#9CA3B4] font-mono tabular-nums truncate">
              {!allReleased
                ? `${releasedCount}/${drama.totalEpisodes} sortis`
                : watchedCount > 0 || isCompleted
                  ? `${watchedCount}/${drama.totalEpisodes} vus`
                  : `${drama.totalEpisodes} ép. sortis`}
            </span>
            {progress?.status ? (
              <span
                className={`inline-flex items-center gap-1 font-medium shrink-0 ${
                  isCompleted
                    ? 'text-emerald-400'
                    : releasedCount === 0
                      ? 'text-[#D9A441]'
                      : 'text-[#F4F4F6]/85'
                }`}
              >
                {isCompleted ? <Check className="w-3.5 h-3.5" /> : null}
                {releasedCount === 0
                  ? 'À venir'
                  : isCompleted
                    ? 'Déjà vu'
                    : WATCH_STATUS_LABEL[progress.status] || progress.status}
              </span>
            ) : null}
          </div>

          {/* Dual-track progress bar: muted grey = released episodes, crimson/emerald = watched */}
          {!allReleased || watchedCount > 0 || isCompleted ? (
            <div className="relative h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
              {!allReleased && releasedPct > 0 ? (
                <div
                  className="absolute inset-y-0 left-0 bg-white/25 rounded-full"
                  style={{ width: `${releasedPct}%` }}
                />
              ) : null}
              {watchedCount > 0 || isCompleted ? (
                <div
                  className={`relative h-full rounded-full transition-all duration-300 ${
                    isCompleted ? 'bg-emerald-400' : 'bg-[#E04F5F]'
                  }`}
                  style={{ width: `${isCompleted ? 100 : watchedPct}%` }}
                />
              ) : null}
            </div>
          ) : null}
        </div>
      </button>
    </article>
  );
}
