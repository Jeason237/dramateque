import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Heart,
  Languages,
  Loader2,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Star,
  X,
} from 'lucide-react';
import { MOOD_OPTIONS } from '../data/seedCatalog';
import {
  AirStatus,
  WatchStatus,
  type CastMember,
  type KdramaItem,
  type StoredWatchStatus,
  type UserDramaProgress,
} from '../types/kdrama';
import { formatDayMonthFrench, formatShortFrenchDate } from '../utils/notifications';
import { DramaPoster } from './DramaPoster';

interface DramaDetailSheetProps {
  drama: KdramaItem | null;
  progress?: UserDramaProgress;
  isTranslating: boolean;
  onClose: () => void;
  onSaveProgress: (drama: KdramaItem, patch: Partial<UserDramaProgress>) => void;
  onTranslateSynopsis: (drama: KdramaItem) => void;
}

const STATUS_OPTIONS: Array<{ value: StoredWatchStatus; label: string }> = [
  { value: WatchStatus.TO_WATCH, label: 'À voir' },
  { value: WatchStatus.WATCHING, label: 'En cours' },
  { value: WatchStatus.COMPLETED, label: 'Déjà vu' },
  { value: WatchStatus.PAUSED, label: 'En pause' },
  { value: WatchStatus.DROPPED, label: 'Abandonné' },
];

const AIR_LABELS: Record<AirStatus, string> = {
  [AirStatus.ONGOING]: 'En cours de diffusion',
  [AirStatus.UPCOMING]: 'À venir',
  [AirStatus.ENDED]: 'Diffusion terminée',
};

function getActorInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function DramaDetailSheet({
  drama,
  progress,
  isTranslating,
  onClose,
  onSaveProgress,
  onTranslateSynopsis,
}: DramaDetailSheetProps) {
  const [noteDraft, setNoteDraft] = useState(progress?.personalNote ?? '');
  const [fetchedCast, setFetchedCast] = useState<CastMember[] | null>(null);
  const [isLoadingCast, setIsLoadingCast] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const castScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setNoteDraft(progress?.personalNote ?? '');
  }, [drama?.dramaId, progress?.personalNote]);

  useEffect(() => {
    setFailedImages({});
    setFetchedCast(null);
    if (castScrollRef.current) {
      castScrollRef.current.scrollLeft = 0;
    }

    if (!drama) {
      setIsLoadingCast(false);
      return;
    }

    // Already enriched with castDetails from TVMaze sync/search
    if (Array.isArray(drama.castDetails)) {
      setIsLoadingCast(false);
      return;
    }

    // Live fallback for dramas cached locally before castDetails existed
    const params = new URLSearchParams();
    if (drama.showId && drama.showId > 0) {
      params.set('showId', String(drama.showId));
    }
    if (drama.title.trim().length >= 2) {
      params.set('title', drama.title.trim());
    }
    if (!params.has('showId') && !params.has('title')) {
      setIsLoadingCast(false);
      return;
    }

    const controller = new AbortController();
    setIsLoadingCast(true);

    fetch(`/api/kdrama/cast?${params.toString()}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { castDetails?: CastMember[] } | null) => {
        if (!controller.signal.aborted && Array.isArray(data?.castDetails) && data.castDetails.length > 0) {
          setFetchedCast(data.castDetails);
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingCast(false);
        }
      });

    return () => controller.abort();
  }, [drama?.dramaId, drama?.showId, drama?.title, drama?.castDetails]);

  useEffect(() => {
    if (!drama) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drama, onClose]);

  if (!drama) return null;

  const displayedCast: CastMember[] =
    Array.isArray(drama.castDetails) && drama.castDetails.length > 0
      ? drama.castDetails
      : fetchedCast && fetchedCast.length > 0
        ? fetchedCast
        : drama.cast.map((name) => ({ name }));

  const scrollCast = (direction: 'prev' | 'next') => {
    const el = castScrollRef.current;
    if (!el) return;
    const distance = Math.max(240, Math.round(el.clientWidth * 0.72));
    el.scrollBy({
      left: direction === 'next' ? distance : -distance,
      behavior: 'smooth',
    });
  };

  const isFav = Boolean(progress?.isFavorite);
  const isNotifying = Boolean(progress?.notifyNewEpisodes);
  const releasedCount = Math.max(0, Math.min(drama.totalEpisodes, drama.releasedEpisodes));
  const allReleased = releasedCount >= drama.totalEpisodes && drama.totalEpisodes > 0;
  const nothingReleasedYet = releasedCount === 0;

  const currentStatus: StoredWatchStatus = progress?.status ?? WatchStatus.TO_WATCH;
  const watched = Math.min(releasedCount, progress?.episodesWatched ?? 0);
  const rating = progress?.rating ?? 0;
  const rewatchCount = progress?.rewatchCount ?? 0;
  const moodTag = progress?.moodTag ?? '';
  const isCompleted = allReleased && currentStatus === WatchStatus.COMPLETED;
  const episodePercent =
    drama.totalEpisodes > 0 ? Math.min(100, Math.round((watched / drama.totalEpisodes) * 100)) : 0;
  const releasedPercent =
    drama.totalEpisodes > 0 ? Math.min(100, Math.round((releasedCount / drama.totalEpisodes) * 100)) : 0;

  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
  const episodeAirMap = new Map<number, string>();
  for (const ep of drama.episodeAirdates ?? []) {
    episodeAirMap.set(ep.number, ep.airdate);
  }

  const handleStatusChange = (status: StoredWatchStatus) => {
    if (status === WatchStatus.COMPLETED && !allReleased) {
      return; // strictly guarded in UI too
    }
    if (status === WatchStatus.WATCHING && nothingReleasedYet) {
      return;
    }
    const patch: Partial<UserDramaProgress> = { status };
    if (status === WatchStatus.COMPLETED) {
      patch.episodesWatched = drama.totalEpisodes;
      patch.completedAt = progress?.completedAt || new Date().toISOString();
    } else if (status === WatchStatus.WATCHING && watched === 0 && releasedCount > 0) {
      patch.episodesWatched = 1;
    }
    onSaveProgress(drama, patch);
  };

  const handleCatchUpReleased = () => {
    if (releasedCount === 0) return;
    onSaveProgress(drama, {
      episodesWatched: releasedCount,
      status: allReleased ? WatchStatus.COMPLETED : WatchStatus.WATCHING,
      ...(allReleased ? { completedAt: progress?.completedAt || new Date().toISOString() } : {}),
    });
  };

  const handleEpisodeDelta = (delta: number) => {
    const next = Math.max(0, Math.min(releasedCount, watched + delta));
    const patch: Partial<UserDramaProgress> = { episodesWatched: next };
    if (allReleased && next >= drama.totalEpisodes) {
      patch.status = WatchStatus.COMPLETED;
      patch.completedAt = progress?.completedAt || new Date().toISOString();
    } else if (next > 0 && currentStatus === WatchStatus.TO_WATCH) {
      patch.status = WatchStatus.WATCHING;
    }
    onSaveProgress(drama, patch);
  };

  const handleEpisodeToggle = (epNumber: number) => {
    if (epNumber > releasedCount) return;
    const next = epNumber === watched ? epNumber - 1 : epNumber;
    handleEpisodeDelta(next - watched);
  };

  const handleRewatch = () => {
    if (!allReleased) return;
    onSaveProgress(drama, {
      status: WatchStatus.COMPLETED,
      episodesWatched: drama.totalEpisodes,
      rewatchCount: Math.min(99, rewatchCount + 1),
      completedAt: new Date().toISOString(),
    });
  };

  const handleSaveNote = () => {
    onSaveProgress(drama, { personalNote: noteDraft.trim().slice(0, 1000) });
  };

  const maxEpisodeGrid = Math.min(drama.totalEpisodes, 150);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end lg:items-center justify-center bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Détails de ${drama.title}`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full lg:max-w-3xl max-h-[92vh] bg-[#161922] border-t lg:border border-white/10 rounded-t-3xl lg:rounded-3xl overflow-hidden flex flex-col"
      >
        {/* Mobile drag handle */}
        <div className="lg:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-white/20" />
        </div>

        {/* Sticky sheet header */}
        <div className="flex items-center justify-between gap-4 px-5 py-3 border-b border-white/[0.08] shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-[#F4F4F6] truncate">{drama.title}</h2>
            <p className="text-xs text-[#9CA3B4] truncate">{drama.originalTitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fiche"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[#F4F4F6] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable sheet body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6 pb-8">
          <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-5">
            <div className="max-w-[180px] mx-auto sm:mx-0 w-full rounded-xl overflow-hidden border border-white/10">
              <DramaPoster drama={drama} />
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onSaveProgress(drama, { isFavorite: !isFav })}
                  className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                    isFav
                      ? 'bg-[#E04F5F] text-white'
                      : 'bg-white/[0.07] hover:bg-white/[0.12] text-[#F4F4F6]'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                  {isFav ? 'Favori' : 'Ajouter aux favoris'}
                </button>

                <button
                  type="button"
                  onClick={() => onSaveProgress(drama, { notifyNewEpisodes: !isNotifying })}
                  className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                    isNotifying
                      ? 'bg-[#E04F5F]/20 text-[#F4F4F6] border border-[#E04F5F]/50'
                      : 'bg-white/[0.07] hover:bg-white/[0.12] text-[#F4F4F6]'
                  }`}
                >
                  {isNotifying ? <BellRing className="w-4 h-4 text-[#E04F5F]" /> : <Bell className="w-4 h-4" />}
                  {isNotifying ? 'Alertes actives' : 'Alerter épisodes'}
                </button>
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm border-t border-b border-white/[0.08] py-3.5">
                <div>
                  <dt className="text-xs text-[#9CA3B4]">Diffusion</dt>
                  <dd className="text-[#F4F4F6] font-medium">{AIR_LABELS[drama.airStatus]}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#9CA3B4]">Épisodes sortis</dt>
                  <dd className="text-[#F4F4F6] font-mono tabular-nums">
                    {releasedCount} / {drama.totalEpisodes}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#9CA3B4]">Plateforme · Chaîne</dt>
                  <dd className="text-[#F4F4F6] font-medium">
                    {drama.platform} · {drama.network}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#9CA3B4]">Prochaine sortie</dt>
                  <dd className="text-[#F4F4F6] font-mono tabular-nums">
                    {drama.nextEpisodeDate
                      ? formatShortFrenchDate(drama.nextEpisodeDate)
                      : allReleased
                        ? 'Tout diffusé'
                        : drama.airDay || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#9CA3B4]">Genres</dt>
                  <dd className="text-[#F4F4F6]">{drama.genres.join(' · ')}</dd>
                </div>
                {drama.communityRating && /\d/.test(drama.communityRating) ? (
                  <div>
                    <dt className="text-xs text-[#9CA3B4]">Note public</dt>
                    <dd className="text-[#D9A441] font-mono tabular-nums">
                      {drama.communityRating}
                    </dd>
                  </div>
                ) : null}
              </dl>

              <div className="space-y-2">
                <p className="text-[15px] leading-relaxed text-[#E2E4EA]">{drama.synopsis}</p>
                {drama.synopsisLang === 'en' ? (
                  <button
                    type="button"
                    disabled={isTranslating}
                    onClick={() => onTranslateSynopsis(drama)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E04F5F] hover:text-[#EB6271] disabled:opacity-60 transition-colors"
                  >
                    {isTranslating ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Languages className="w-3.5 h-3.5" />
                    )}
                    Traduire le synopsis en français
                  </button>
                ) : null}
              </div>

              {drama.sourceUrl ? (
                <a
                  href={drama.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-[#9CA3B4] hover:text-[#F4F4F6] underline underline-offset-4 transition-colors"
                >
                  Source : {drama.sourceTitle || drama.sourceUrl}
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : null}
            </div>
          </div>

          {/* Main cast carousel */}
          {displayedCast.length > 0 || isLoadingCast ? (
            <section className="space-y-3 pt-4 border-t border-white/[0.08]" aria-label="Acteurs principaux">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-baseline gap-2.5 min-w-0">
                  <h3 className="font-display text-base font-semibold text-[#F4F4F6]">
                    Acteurs principaux
                  </h3>
                  {displayedCast.length > 0 ? (
                    <span className="text-xs text-[#9CA3B4] font-mono tabular-nums">
                      {displayedCast.length}
                    </span>
                  ) : null}
                </div>
                {displayedCast.length > 3 ? (
                  <div className="hidden sm:flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => scrollCast('prev')}
                      aria-label="Acteurs précédents"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-[#F4F4F6] transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollCast('next')}
                      aria-label="Acteurs suivants"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-[#F4F4F6] transition-colors"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                ) : null}
              </div>

              <div
                ref={castScrollRef}
                className="flex gap-3 overflow-x-auto snap-x snap-mandatory no-scrollbar pb-1 -mx-5 px-5 sm:mx-0 sm:px-0"
              >
                {isLoadingCast && displayedCast.every((m) => !m.imageUrl && !m.character)
                  ? Array.from({ length: 6 }, (_, idx) => (
                      <div key={`cast-skel-${idx}`} className="w-[104px] sm:w-[116px] shrink-0 snap-start">
                        <div className="aspect-[3/4] rounded-xl bg-white/[0.05] border border-white/[0.06] animate-pulse" />
                        <div className="mt-2 h-3 w-4/5 rounded bg-white/[0.06] animate-pulse" />
                        <div className="mt-1.5 h-2.5 w-3/5 rounded bg-white/[0.04] animate-pulse" />
                      </div>
                    ))
                  : displayedCast.map((actor) => {
                      const imgKey = `${drama.dramaId}:${actor.name}`;
                      const showImage = Boolean(actor.imageUrl) && !failedImages[imgKey];
                      return (
                        <article
                          key={actor.name}
                          className="w-[104px] sm:w-[116px] shrink-0 snap-start"
                        >
                          <div className="aspect-[3/4] rounded-xl overflow-hidden bg-[#0E1015] border border-white/[0.08] relative">
                            {showImage ? (
                              <img
                                src={actor.imageUrl}
                                alt={actor.name}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setFailedImages((prev) => ({ ...prev, [imgKey]: true }))
                                }
                                className="w-full h-full object-cover object-top"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#1D212D] to-[#0E1015] text-[#9CA3B4] font-display text-lg font-bold tracking-wide select-none">
                                {getActorInitials(actor.name)}
                              </div>
                            )}
                          </div>
                          <p
                            className="mt-2 text-xs font-semibold text-[#F4F4F6] leading-snug line-clamp-2"
                            title={actor.name}
                          >
                            {actor.name}
                          </p>
                          {actor.character ? (
                            <p
                              className="text-[11px] text-[#9CA3B4] truncate mt-0.5"
                              title={actor.character}
                            >
                              {actor.character}
                            </p>
                          ) : null}
                        </article>
                      );
                    })}
              </div>
            </section>
          ) : null}

          {/* Watch status selector STRICTLY guarded by releasedEpisodes */}
          <section className="space-y-3 pt-4 border-t border-white/[0.08]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-[#F4F4F6]">Statut de visionnage</h3>
              {!allReleased ? (
                <span className="text-xs text-[#D9A441] font-mono tabular-nums">
                  {nothingReleasedYet
                    ? 'Aucun épisode encore diffusé'
                    : `${drama.totalEpisodes - releasedCount} ép. non sortis — « Déjà vu » verrouillé`}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-2">
              {STATUS_OPTIONS.map((opt) => {
                const active =
                  progress?.status === opt.value &&
                  !(opt.value === WatchStatus.COMPLETED && !allReleased);
                const lockedCompleted = opt.value === WatchStatus.COMPLETED && !allReleased;
                const lockedWatching = opt.value === WatchStatus.WATCHING && nothingReleasedYet;
                const isDisabled = lockedCompleted || lockedWatching;

                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => handleStatusChange(opt.value)}
                    title={
                      lockedCompleted
                        ? 'Disponible uniquement quand tous les épisodes seront sortis'
                        : lockedWatching
                          ? 'Aucun épisode encore diffusé'
                          : undefined
                    }
                    className={`min-h-[44px] px-4 rounded-xl text-sm font-medium transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                      isDisabled
                        ? 'bg-white/[0.03] text-[#6B7280] border border-white/[0.05] cursor-not-allowed'
                        : active
                          ? opt.value === WatchStatus.COMPLETED
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
                            : 'bg-[#E04F5F] text-white'
                          : 'bg-white/[0.05] text-[#9CA3B4] hover:text-[#F4F4F6] hover:bg-white/[0.1]'
                    }`}
                  >
                    {isDisabled ? <Lock className="w-3.5 h-3.5" /> : null}
                    {opt.value === WatchStatus.COMPLETED && active ? <Check className="w-4 h-4" /> : null}
                    {lockedCompleted ? 'Déjà vu (verrouillé)' : opt.label}
                  </button>
                );
              })}

              {/* Smart alternative for ongoing dramas: mark only released episodes watched */}
              {!allReleased && releasedCount > 0 && watched < releasedCount ? (
                <button
                  type="button"
                  onClick={handleCatchUpReleased}
                  className="min-h-[44px] px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-sm font-medium text-[#F4F4F6] transition-colors whitespace-nowrap font-mono tabular-nums"
                >
                  À jour ({releasedCount}/{drama.totalEpisodes})
                </button>
              ) : null}
            </div>
          </section>

          {/* Episode tracker (3-state: Watched / Released / Locked future) */}
          <section className="space-y-3 pt-4 border-t border-white/[0.08]">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-[#F4F4F6]">Progression des épisodes</h3>
                <p className="text-xs text-[#9CA3B4] font-mono tabular-nums mt-0.5">
                  {watched} vus · {releasedCount} sortis · {drama.totalEpisodes} total
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleEpisodeDelta(-1)}
                  disabled={watched <= 0}
                  aria-label="Retirer un épisode vu"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white/[0.07] hover:bg-white/[0.12] disabled:opacity-35 disabled:cursor-not-allowed text-[#F4F4F6] transition-colors"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleEpisodeDelta(1)}
                  disabled={watched >= releasedCount}
                  aria-label="Ajouter un épisode vu"
                  title={
                    watched >= releasedCount && !allReleased
                      ? 'Les prochains épisodes ne sont pas encore sortis'
                      : undefined
                  }
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#E04F5F] hover:bg-[#EB6271] disabled:bg-white/[0.06] disabled:text-[#6B7280] disabled:cursor-not-allowed text-white transition-colors"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Dual bar: released vs watched */}
            <div className="relative h-2 w-full rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="absolute inset-y-0 left-0 bg-white/25 rounded-full"
                style={{ width: `${releasedPercent}%` }}
              />
              <div
                className={`relative h-full rounded-full transition-all duration-200 ${
                  isCompleted ? 'bg-emerald-400' : 'bg-[#E04F5F]'
                }`}
                style={{ width: `${episodePercent}%` }}
              />
            </div>

            <div className="flex flex-wrap gap-4 text-[11px] text-[#9CA3B4]">
              <span>Couleur vive : vu</span>
              <span>Gris clair : sorti (cliquable)</span>
              {!allReleased ? (
                <span>Cadenas : pas encore diffusé en Corée</span>
              ) : null}
            </div>

            <div className="grid grid-cols-5 sm:grid-cols-8 gap-2 pt-1 max-h-72 overflow-y-auto pr-1">
              {Array.from({ length: maxEpisodeGrid }, (_, i) => i + 1).map((ep) => {
                const airdate = episodeAirMap.get(ep) || '';
                const isReleased = ep <= releasedCount && (!airdate || airdate <= todayStr);
                const seen = ep <= watched;

                return (
                  <button
                    key={ep}
                    type="button"
                    disabled={!isReleased}
                    onClick={() => handleEpisodeToggle(ep)}
                    aria-label={
                      !isReleased
                        ? `Épisode ${ep} pas encore sorti`
                        : `Marquer jusqu'à l'épisode ${ep}`
                    }
                    aria-pressed={seen}
                    title={
                      !isReleased
                        ? airdate
                          ? `Sortie prévue : ${formatShortFrenchDate(airdate)}`
                          : 'Pas encore diffusé'
                        : airdate
                          ? `Sorti le ${formatShortFrenchDate(airdate)}`
                          : `Épisode ${ep} disponible`
                    }
                    className={`min-h-[48px] px-1 rounded-xl font-mono tabular-nums transition-colors flex flex-col items-center justify-center leading-tight ${
                      !isReleased
                        ? 'bg-white/[0.02] text-[#5B6270] border border-dashed border-white/[0.08] cursor-not-allowed'
                        : seen
                          ? isCompleted
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                            : 'bg-[#E04F5F]/20 text-white border border-[#E04F5F]/50'
                          : 'bg-white/[0.07] text-[#E2E4EA] hover:bg-white/[0.14] border border-white/[0.12]'
                    }`}
                  >
                    <span className="text-xs inline-flex items-center gap-0.5">
                      {!isReleased ? <Lock className="w-2.5 h-2.5" /> : null}
                      {ep}
                    </span>
                    {airdate ? (
                      <span className="text-[9px] opacity-70 mt-0.5">{formatDayMonthFrench(airdate)}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Personal journal / Rewatch options */}
          <section className="space-y-4 pt-4 border-t border-white/[0.08]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-[#F4F4F6]">
                  Notes et souvenirs personnels
                </h3>
                {progress?.completedAt && allReleased ? (
                  <p className="text-xs text-[#9CA3B4] mt-0.5">
                    Terminé le {formatShortFrenchDate(progress.completedAt)}
                    {rewatchCount > 0 ? ` · Revu ${rewatchCount} fois` : ''}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                disabled={!allReleased}
                onClick={handleRewatch}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] disabled:opacity-40 disabled:cursor-not-allowed text-sm font-medium text-[#F4F4F6] transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                Revoir ({rewatchCount})
              </button>
            </div>

            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => onSaveProgress(drama, { rating: rating === star ? 0 : star })}
                  aria-label={`Noter ${star} sur 5`}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-white/[0.06] transition-colors"
                >
                  <Star
                    className={`w-6 h-6 ${
                      star <= rating ? 'text-[#D9A441] fill-current' : 'text-white/25'
                    }`}
                  />
                </button>
              ))}
              <span className="ml-2 text-sm text-[#9CA3B4] font-mono tabular-nums">
                {rating > 0 ? `${rating}/5` : 'Non noté'}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {MOOD_OPTIONS.map((mood) => {
                const active = moodTag === mood;
                return (
                  <button
                    key={mood}
                    type="button"
                    onClick={() => onSaveProgress(drama, { moodTag: active ? '' : mood })}
                    className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#D9A441]/20 text-[#F3CA77] border border-[#D9A441]/50'
                        : 'bg-white/[0.04] text-[#9CA3B4] hover:text-[#F4F4F6] hover:bg-white/[0.09]'
                    }`}
                  >
                    {mood}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              <label htmlFor="personal-note" className="block text-xs text-[#9CA3B4]">
                Avis ou souvenir personnel
              </label>
              <textarea
                id="personal-note"
                rows={3}
                maxLength={1000}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Notez votre avis, une scène marquante ou votre OST préférée..."
                className="w-full rounded-xl bg-[#0E1015] border border-white/10 focus:border-[#E04F5F] focus:outline-none px-4 py-3 text-sm text-[#F4F4F6] placeholder:text-[#6B7280] resize-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#9CA3B4]">
                  {progress?.personalNote?.trim()
                    ? 'Enregistrée dans « Déjà vus › Notes »'
                    : 'Vos notes sont regroupées dans « Déjà vus › Notes ».'}
                </p>
                <button
                  type="button"
                  onClick={handleSaveNote}
                  className="min-h-[44px] px-5 rounded-xl bg-[#E04F5F] hover:bg-[#EB6271] text-white text-sm font-medium transition-colors"
                >
                  Enregistrer la note
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
