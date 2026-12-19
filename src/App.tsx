import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Compass,
  Heart,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Search,
  Star,
} from 'lucide-react';
import { AlertsView } from './components/AlertsView';
import { DramaCard } from './components/DramaCard';
import { DramaDetailSheet } from './components/DramaDetailSheet';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SignInPromptModal } from './components/SignInPromptModal';
import { SignOutConfirmModal } from './components/SignOutConfirmModal';
import { GENRE_FILTERS, HERO_BANNER_IMAGE } from './data/seedCatalog';
import { useDramatequeStore } from './hooks/useDramatequeStore';
import { AirStatus, AlertType, WatchStatus, type ActiveTab, type EpisodeAlert, type KdramaItem } from './types/kdrama';
import { formatShortFrenchDate, hoursUntilNextDailySync } from './utils/notifications';

function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

const STATUS_FILTER_OPTIONS = [
  { value: 'all', label: 'Tous' },
  { value: AirStatus.ONGOING, label: 'En cours' },
  { value: AirStatus.UPCOMING, label: 'À venir' },
  { value: AirStatus.ENDED, label: 'Terminés' },
] as const;

type StatusFilter = (typeof STATUS_FILTER_OPTIONS)[number]['value'];
type WatchedSubFilter = 'all' | 'completed' | 'watching' | 'notes' | 'to_watch' | 'rewatched';

function DramatequeApp() {
  const store = useDramatequeStore();

  const [activeTab, setActiveTab] = useState<ActiveTab>('discover');
  const [selectedDramaId, setSelectedDramaId] = useState<string | null>(null);

  const [monthFilter, setMonthFilter] = useState<string>('all'); // 'all' | 'YYYY-MM'
  const [localFilterText, setLocalFilterText] = useState('');
  const [genreFilter, setGenreFilter] = useState('Tous');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [watchedSubFilter, setWatchedSubFilter] = useState<WatchedSubFilter>('completed');

  const [liveResults, setLiveResults] = useState<KdramaItem[]>([]);
  const [isLiveSearching, setIsLiveSearching] = useState(false);
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [allowLocalSession, setAllowLocalSession] = useState(false);
  const [pendingSave, setPendingSave] = useState<{
    drama: KdramaItem;
    patch: Parameters<typeof store.saveProgress>[1];
    actionLabel: string;
  } | null>(null);
  const applyPendingAfterAuthRef = useRef(false);

  const remainingHours = hoursUntilNextDailySync(store.lastSyncAt);

  // Resolve selected drama from active 3-month catalog, personal library, or live inline search
  const selectedDrama = useMemo(() => {
    if (!selectedDramaId) return null;
    return (
      store.catalog.find((d) => d.dramaId === selectedDramaId) ||
      store.libraryDramas.find((d) => d.dramaId === selectedDramaId) ||
      liveResults.find((d) => d.dramaId === selectedDramaId) ||
      null
    );
  }, [liveResults, selectedDramaId, store.catalog, store.libraryDramas]);

  // Count dramas belonging to each of the 3 months (Passé / Présent / Futur)
  const monthCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const m of store.months) map[m.key] = 0;
    for (const drama of store.catalog) {
      for (const mk of drama.activeMonths ?? []) {
        if (mk in map) map[mk] += 1;
      }
    }
    return map;
  }, [store.catalog, store.months]);

  const filteredCatalog = useMemo(() => {
    const q = normalizeSearchText(localFilterText);
    return store.catalog.filter((drama) => {
      if (monthFilter !== 'all') {
        const hasMonth = (drama.activeMonths ?? []).includes(monthFilter);
        if (!hasMonth) return false;
      }
      if (statusFilter !== 'all' && drama.airStatus !== statusFilter) return false;
      if (
        genreFilter !== 'Tous' &&
        !drama.genres.some((g) => normalizeSearchText(g).includes(normalizeSearchText(genreFilter)))
      ) {
        return false;
      }
      if (q) {
        const hay = normalizeSearchText(
          `${drama.title} ${drama.originalTitle} ${(drama.alternateTitles ?? []).join(' ')} ${drama.platform} ${drama.network} ${drama.cast.join(' ')} ${drama.genres.join(' ')} ${drama.synopsis}`,
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [genreFilter, localFilterText, monthFilter, statusFilter, store.catalog]);

  // Deduplicated live search matches not already shown in filteredCatalog
  const extraLiveResults = useMemo(() => {
    if (!localFilterText.trim()) return [];
    const shownIds = new Set(store.catalog.map((d) => d.dramaId));
    return liveResults.filter((d) => !shownIds.has(d.dramaId));
  }, [liveResults, localFilterText, store.catalog]);

  // Seamless automatic live search inside the single filter bar (no button, no modal)
  useEffect(() => {
    const trimmed = localFilterText.trim();
    if (trimmed.length < 2) {
      setLiveResults([]);
      setIsLiveSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsLiveSearching(true);
      try {
        const items = await store.searchCatalogLive(trimmed, controller.signal);
        if (!controller.signal.aborted) {
          setLiveResults(items);
        }
      } catch {
        if (!controller.signal.aborted) {
          setLiveResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLiveSearching(false);
        }
      }
    }, 450);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [localFilterText, store.searchCatalogLive]);

  // Personal library tabs (Favoris / Déjà vus / Notes) keep past months' saved dramas forever
  // without ever exposing them inside Découvrir
  const favoriteDramas = useMemo(
    () => store.libraryDramas.filter((d) => store.progressMap[d.dramaId]?.isFavorite),
    [store.libraryDramas, store.progressMap],
  );

  const notesCount = useMemo(
    () =>
      store.libraryDramas.filter((d) => Boolean(store.progressMap[d.dramaId]?.personalNote?.trim())).length,
    [store.libraryDramas, store.progressMap],
  );

  const watchedDramas = useMemo(() => {
    return store.libraryDramas.filter((d) => {
      const p = store.progressMap[d.dramaId];
      if (!p) return false;
      if (watchedSubFilter === 'completed') {
        const allReleased = d.releasedEpisodes >= d.totalEpisodes && d.totalEpisodes > 0;
        return allReleased && p.status === WatchStatus.COMPLETED;
      }
      if (watchedSubFilter === 'watching') return p.status === WatchStatus.WATCHING;
      if (watchedSubFilter === 'notes') return Boolean(p.personalNote?.trim());
      if (watchedSubFilter === 'to_watch') return p.status === WatchStatus.TO_WATCH;
      if (watchedSubFilter === 'rewatched') return p.rewatchCount > 0;
      return true;
    });
  }, [store.libraryDramas, store.progressMap, watchedSubFilter]);

  // Automatically save the pending action to Firestore as soon as the user finishes signing in
  useEffect(() => {
    if (!store.user || !pendingSave || !applyPendingAfterAuthRef.current) return;
    applyPendingAfterAuthRef.current = false;
    const action = pendingSave;
    setPendingSave(null);
    setAllowLocalSession(false);
    void store.saveProgress(action.drama, action.patch);
  }, [pendingSave, store.user]);

  useEffect(() => {
    if (store.authError && pendingSave && applyPendingAfterAuthRef.current) {
      applyPendingAfterAuthRef.current = false;
      setPendingSave(null);
    }
  }, [pendingSave, store.authError]);

  const getSaveActionLabel = (patch: Parameters<typeof store.saveProgress>[1]): string => {
    if (patch.isFavorite === true) return 'ajouter ce K-Drama à vos favoris';
    if (patch.isFavorite === false) return 'mettre à jour vos favoris';
    if (patch.notifyNewEpisodes === true) return 'activer les alertes d’épisodes';
    if (patch.notifyNewEpisodes === false) return 'mettre à jour vos alertes';
    if (patch.personalNote !== undefined) return 'sauvegarder votre note personnelle';
    if (patch.rating !== undefined) return 'enregistrer votre note';
    if (patch.rewatchCount !== undefined) return 'enregistrer ce revisionnage';
    if (patch.status === WatchStatus.COMPLETED) return 'marquer cette série « Déjà vu »';
    if (patch.episodesWatched !== undefined) return 'sauvegarder votre progression';
    return 'sauvegarder votre suivi';
  };

  const commitSaveOrPrompt = (drama: KdramaItem, patch: Parameters<typeof store.saveProgress>[1]) => {
    if (store.user || allowLocalSession) {
      void store.saveProgress(drama, patch);
      return;
    }
    setPendingSave({
      drama,
      patch,
      actionLabel: getSaveActionLabel(patch),
    });
  };

  const handleToggleFavorite = (drama: KdramaItem) => {
    const current = Boolean(store.progressMap[drama.dramaId]?.isFavorite);
    commitSaveOrPrompt(drama, { isFavorite: !current });
  };

  const handleToggleNotify = (drama: KdramaItem) => {
    const current = Boolean(store.progressMap[drama.dramaId]?.notifyNewEpisodes);
    commitSaveOrPrompt(drama, { notifyNewEpisodes: !current });
  };

  const handleSaveProgressFromSheet = (drama: KdramaItem, patch: Parameters<typeof store.saveProgress>[1]) => {
    commitSaveOrPrompt(drama, patch);
  };

  const handleSelectDrama = (drama: KdramaItem) => {
    setSelectedDramaId(drama.dramaId);
  };

  const handleSelectById = (dramaId: string) => {
    const found =
      store.catalog.find((d) => d.dramaId === dramaId) ||
      store.libraryDramas.find((d) => d.dramaId === dramaId);
    if (found) {
      setSelectedDramaId(found.dramaId);
    }
  };

  const handleOpenAlert = (alert: EpisodeAlert) => {
    if (alert.type === AlertType.AI_SYNC || alert.dramaId === 'catalog-sync') {
      setActiveTab('discover');
      return;
    }
    const byId =
      store.catalog.find((d) => d.dramaId === alert.dramaId) ||
      store.libraryDramas.find((d) => d.dramaId === alert.dramaId);
    if (byId) {
      setSelectedDramaId(byId.dramaId);
      return;
    }
    const normalizedTitle = normalizeSearchText(alert.dramaTitle);
    const byTitle =
      store.catalog.find((d) => normalizeSearchText(d.title) === normalizedTitle) ||
      store.libraryDramas.find((d) => normalizeSearchText(d.title) === normalizedTitle);
    if (byTitle) {
      setSelectedDramaId(byTitle.dramaId);
      return;
    }
    // If truly not found in active catalog or personal library, navigate to Discover inline search
    setActiveTab('discover');
    setMonthFilter('all');
    setStatusFilter('all');
    setGenreFilter('Tous');
    setLocalFilterText(alert.dramaTitle);
  };

  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof Compass; badge?: number }> = [
    { id: 'discover', label: 'Découvrir', icon: Compass },
    { id: 'favorites', label: 'Favoris', icon: Heart, badge: store.stats.favoritesCount || undefined },
    { id: 'watched', label: 'Déjà vus', icon: CheckCircle2, badge: store.stats.completedCount || undefined },
    { id: 'alerts', label: 'Alertes', icon: Bell, badge: store.stats.unreadAlertsCount || undefined },
  ];

  return (
    <div className="min-h-screen bg-[#0E1015] text-[#F4F4F6] flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-14 lg:h-16 bg-[#0E1015]/88 backdrop-blur-md border-b border-white/[0.08] px-4 lg:px-8 flex items-center justify-between gap-3 lg:gap-8">
        <button
          type="button"
          onClick={() => setActiveTab('discover')}
          className="font-display text-lg lg:text-xl font-bold tracking-tight text-[#F4F4F6] whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E04F5F] rounded-lg"
        >
          DramaListe
        </button>

        <nav className="hidden lg:flex items-center gap-7 text-sm font-medium text-[#9CA3B4]" aria-label="Navigation principale">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors ${
                  active ? 'text-[#F4F4F6]' : 'hover:text-[#F4F4F6]'
                }`}
              >
                {item.label}
                {item.badge ? (
                  <span className="ml-1.5 font-mono text-xs tabular-nums text-[#E04F5F]">
                    {item.badge}
                  </span>
                ) : null}
                {active ? (
                  <span className="absolute left-0 right-0 -bottom-[21px] h-[2px] bg-[#E04F5F]" />
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
          {store.user ? (
            <button
              type="button"
              onClick={() => setShowSignOutConfirm(true)}
              disabled={store.authBusy}
              className="inline-flex items-center gap-2 min-h-[40px] px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[#F4F4F6] transition-colors whitespace-nowrap shrink-0"
              title={`Connecté : ${store.user.email || store.user.displayName}`}
            >
              <span className="hidden sm:inline truncate max-w-[110px]">
                {store.user.displayName?.split(' ')[0] || 'Profil'}
              </span>
              <LogOut className="w-4 h-4 text-[#9CA3B4]" />
            </button>
          ) : (
            <button
              type="button"
              onClick={store.handleSignIn}
              disabled={store.authBusy || !store.authReady}
              className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-[#E04F5F] hover:bg-[#EB6271] disabled:opacity-60 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" />
              Connexion
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-24 lg:pb-12">
        {store.authError ? (
          <div
            role="alert"
            className="mb-5 p-4 rounded-2xl bg-amber-500/10 border border-amber-400/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-amber-100"
          >
            <p className="leading-relaxed">{store.authError}</p>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={store.handleSignIn}
                disabled={store.authBusy}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#E04F5F] hover:bg-[#EB6271] disabled:opacity-60 text-xs font-medium text-white transition-colors whitespace-nowrap"
              >
                Réessayer
              </button>
              {store.canUseRedirectAuth ? (
                <button
                  type="button"
                  onClick={store.handleSignInRedirect}
                  disabled={store.authBusy}
                  className="min-h-[38px] px-3.5 rounded-xl bg-white/[0.1] hover:bg-white/[0.16] disabled:opacity-60 text-xs font-medium text-white transition-colors whitespace-nowrap"
                >
                  Via redirection
                </button>
              ) : null}
              <button
                type="button"
                onClick={store.clearAuthError}
                className="min-h-[38px] px-2.5 text-xs font-medium text-amber-100/80 hover:text-white underline underline-offset-4 whitespace-nowrap"
              >
                Fermer
              </button>
            </div>
          </div>
        ) : null}

        {activeTab === 'discover' ? (
          <div className="space-y-7">
            {/* Cinematic Hero Banner */}
            <section className="relative rounded-3xl overflow-hidden border border-white/[0.08] bg-[#161922] min-h-[210px] sm:min-h-[250px] flex items-end">
              <img
                src={HERO_BANNER_IMAGE}
                alt="Séoul au crépuscule"
                referrerPolicy="no-referrer"
                className="absolute inset-0 h-full w-full object-cover object-center"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#0E1015]/95 via-[#0E1015]/58 to-[#0E1015]/20"
              />

              <div className="relative z-10 w-full p-5 sm:p-8 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
                <div className="max-w-xl space-y-2">
                  <h1 className="font-display text-[clamp(1.65rem,3.4vw,2.5rem)] font-bold leading-[1.12] tracking-tight text-white text-balance">
                    Suivez chaque épisode sorti, prévu ou déjà vu.
                  </h1>
                  <p className="text-sm sm:text-[15px] text-white/75 leading-relaxed max-w-lg">
                    Vos K-Dramas sur 3 mois, mis à jour chaque jour.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => store.syncWithAI(true)}
                    disabled={store.isSyncing}
                    className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl bg-[#E04F5F] hover:bg-[#EB6271] disabled:opacity-60 text-sm font-medium text-white transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className={`w-4 h-4 ${store.isSyncing ? 'animate-spin' : ''}`} />
                    {store.isSyncing ? 'Chargement 3 mois…' : 'Actualiser maintenant'}
                  </button>
                </div>
              </div>
            </section>

            {store.syncError ? (
              <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-4 text-sm text-rose-200">
                <span>{store.syncError}</span>
                <button
                  type="button"
                  onClick={store.clearSyncError}
                  className="text-xs font-medium underline underline-offset-4 shrink-0"
                >
                  Fermer
                </button>
              </div>
            ) : null}

            {store.translationWarning ? (
              <div className="px-4 py-3 rounded-2xl bg-amber-500/10 border border-amber-400/25 text-xs text-amber-100">
                {store.translationWarning}
              </div>
            ) : null}

            {/* Compact Horizontal 3-Month Carousel */}
            <section className="space-y-2.5 border-b border-white/[0.08] pb-4">
              <div className="flex items-center justify-between gap-2 text-xs text-[#9CA3B4]">
                <div className="flex items-center gap-x-2 min-w-0 truncate">
                  <span className="text-[#F4F4F6] font-mono tabular-nums shrink-0">
                    {filteredCatalog.length} K-Drama{filteredCatalog.length > 1 ? 's' : ''}
                  </span>
                  {store.lastSyncAt ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate font-mono tabular-nums">
                        {remainingHours === 0
                          ? 'Actualisation prête'
                          : `Màj ${formatShortFrenchDate(store.lastSyncAt)}`}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>

              <div
                className="flex items-center gap-2 overflow-x-auto no-scrollbar snap-x snap-mandatory -mx-4 px-4 sm:mx-0 sm:px-0 pb-0.5"
                role="tablist"
                aria-label="Choisir le mois"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={monthFilter === 'all'}
                  onClick={() => setMonthFilter('all')}
                  className={`shrink-0 snap-start min-h-[44px] px-3.5 rounded-xl text-left transition-colors border inline-flex items-center gap-2 whitespace-nowrap ${
                    monthFilter === 'all'
                      ? 'bg-[#E04F5F]/15 border-[#E04F5F]/60 text-white'
                      : 'bg-[#161922] border-white/[0.07] text-[#9CA3B4] hover:text-white hover:border-white/[0.14]'
                  }`}
                >
                  <span className="font-display text-sm font-semibold">3 mois</span>
                  <span className="font-mono text-xs tabular-nums opacity-75">{store.catalog.length}</span>
                </button>

                {store.months.map((m) => {
                  const active = monthFilter === m.key;
                  return (
                    <button
                      key={m.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setMonthFilter(m.key)}
                      className={`shrink-0 snap-start min-h-[44px] px-3.5 rounded-xl text-left transition-colors border inline-flex items-center gap-2 whitespace-nowrap ${
                        active
                          ? 'bg-[#E04F5F]/15 border-[#E04F5F]/60 text-white'
                          : 'bg-[#161922] border-white/[0.07] text-[#9CA3B4] hover:text-white hover:border-white/[0.14]'
                      }`}
                    >
                      <span className="font-display text-sm font-semibold">{m.label}</span>
                      <span className="font-mono text-xs tabular-nums opacity-75">
                        {monthCounts[m.key] ?? 0}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Filter Toolbar */}
            <div className="space-y-3">
              <div className="flex flex-col md:flex-row md:items-center gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#9CA3B4] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={localFilterText}
                    onChange={(e) => setLocalFilterText(e.target.value)}
                    placeholder="Rechercher un titre, acteur, chaîne…"
                    className="w-full min-h-[44px] pl-10 pr-10 rounded-xl bg-[#161922] border border-white/[0.08] focus:border-[#E04F5F] focus:outline-none text-sm text-[#F4F4F6] placeholder:text-[#6B7280]"
                  />
                  {isLiveSearching ? (
                    <Loader2 className="w-4 h-4 text-[#E04F5F] animate-spin absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  ) : null}
                </div>

                <div
                  className="flex items-center gap-1 p-1 rounded-xl bg-[#161922] border border-white/[0.07] overflow-x-auto no-scrollbar"
                  role="tablist"
                  aria-label="Filtrer par diffusion"
                >
                  {STATUS_FILTER_OPTIONS.map((opt) => {
                    const active = statusFilter === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setStatusFilter(opt.value)}
                        className={`min-h-[36px] px-3.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                          active ? 'bg-[#E04F5F] text-white' : 'text-[#9CA3B4] hover:text-[#F4F4F6]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {GENRE_FILTERS.map((genre) => {
                  const active = genreFilter === genre;
                  return (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => setGenreFilter(genre)}
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-white text-[#0E1015]'
                          : 'bg-[#161922] text-[#9CA3B4] hover:text-[#F4F4F6] border border-white/[0.06]'
                      }`}
                    >
                      {genre}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Drama Grid + Seamless Inline Live Results */}
            {store.catalog.length === 0 && (store.isSyncing || !store.lastSyncAt) && !store.syncError ? (
              <div className="py-16 text-center rounded-2xl bg-[#161922] border border-white/[0.07] space-y-3">
                <RefreshCw className="w-6 h-6 text-[#E04F5F] animate-spin mx-auto" />
                <p className="text-sm text-[#9CA3B4]">
                  Chargement des K-Dramas sur les 3 mois…
                </p>
              </div>
            ) : filteredCatalog.length === 0 && extraLiveResults.length === 0 ? (
              isLiveSearching ? (
                <div className="py-14 text-center rounded-2xl bg-[#161922] border border-white/[0.07] space-y-2">
                  <Loader2 className="w-6 h-6 text-[#E04F5F] animate-spin mx-auto" />
                  <p className="text-sm text-[#9CA3B4]">
                    Recherche en direct de « {localFilterText.trim()} »…
                  </p>
                </div>
              ) : (
                <div className="py-14 text-center rounded-2xl bg-[#161922] border border-white/[0.07] space-y-2 px-4">
                  <p className="text-base font-medium text-[#F4F4F6]">Aucun K-Drama ne correspond</p>
                  <p className="text-sm text-[#9CA3B4]">
                    Essayez un autre mot-clé, un acteur ou changez le mois sélectionné.
                  </p>
                </div>
              )
            ) : (
              <div className="space-y-8">
                {filteredCatalog.length > 0 ? (
                  <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-5">
                    {filteredCatalog.map((drama) => (
                      <DramaCard
                        key={drama.dramaId}
                        drama={drama}
                        progress={store.progressMap[drama.dramaId]}
                        onSelect={handleSelectDrama}
                        onToggleFavorite={handleToggleFavorite}
                        onToggleNotify={handleToggleNotify}
                      />
                    ))}
                  </div>
                ) : null}

                {extraLiveResults.length > 0 ? (
                  <section className="space-y-3 pt-4 border-t border-white/[0.08]">
                    <p className="text-xs font-medium text-[#9CA3B4]">
                      Autres résultats trouvés en direct pour « {localFilterText.trim()} » ({extraLiveResults.length})
                    </p>
                    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-5">
                      {extraLiveResults.map((drama) => (
                        <DramaCard
                          key={drama.dramaId}
                          drama={drama}
                          progress={store.progressMap[drama.dramaId]}
                          onSelect={handleSelectDrama}
                          onToggleFavorite={handleToggleFavorite}
                          onToggleNotify={handleToggleNotify}
                        />
                      ))}
                    </div>
                  </section>
                ) : null}
              </div>
            )}

            {store.syncSources.length > 0 ? (
              <section className="pt-6 border-t border-white/[0.08] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#9CA3B4]">
                <span>Source :</span>
                {store.syncSources.map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-[#F4F4F6] underline underline-offset-4 truncate max-w-[280px]"
                  >
                    {src.title || src.url}
                  </a>
                ))}
              </section>
            ) : null}
          </div>
        ) : null}

        {activeTab === 'favorites' ? (
          <div className="space-y-6">
            <div className="pb-5 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F4F6]">
                  Vos favoris
                </h1>
                <p className="text-sm text-[#9CA3B4] mt-1 font-mono tabular-nums">
                  {favoriteDramas.length} série{favoriteDramas.length > 1 ? 's' : ''} enregistrée
                  {favoriteDramas.length > 1 ? 's' : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('discover')}
                className="min-h-[44px] px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-sm font-medium text-[#F4F4F6] transition-colors self-start sm:self-auto"
              >
                Explorer le catalogue
              </button>
            </div>

            {favoriteDramas.length === 0 ? (
              <div className="py-16 text-center rounded-2xl bg-[#161922] border border-white/[0.07] px-5 space-y-2">
                <Heart className="w-7 h-7 text-[#9CA3B4] mx-auto mb-1" />
                <p className="text-base font-medium text-[#F4F4F6]">Aucun favori pour l’instant</p>
                <p className="text-sm text-[#9CA3B4] max-w-sm mx-auto">
                  Appuyez sur le cœur d’un K-Drama pour le retrouver ici et activer les alertes de sorties.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-5">
                {favoriteDramas.map((drama) => (
                  <DramaCard
                    key={drama.dramaId}
                    drama={drama}
                    progress={store.progressMap[drama.dramaId]}
                    onSelect={handleSelectDrama}
                    onToggleFavorite={handleToggleFavorite}
                    onToggleNotify={handleToggleNotify}
                  />
                ))}
              </div>
            )}
          </div>
        ) : null}

        {activeTab === 'watched' ? (
          <div className="space-y-6">
            <div className="pb-5 border-b border-white/[0.08] space-y-4">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F4F6]">
                  Déjà vus et suivi
                </h1>
                <p className="text-sm text-[#9CA3B4] mt-1 font-mono tabular-nums">
                  {store.stats.completedCount} terminé{store.stats.completedCount > 1 ? 's' : ''} ·{' '}
                  {store.stats.watchingCount} en cours · {store.stats.totalEpisodesWatched} ép. vus
                </p>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'completed', label: 'Déjà vus' },
                    { id: 'watching', label: 'En cours' },
                    { id: 'notes', label: notesCount > 0 ? `Notes (${notesCount})` : 'Notes' },
                    { id: 'rewatched', label: 'Revus' },
                    { id: 'to_watch', label: 'À voir' },
                    { id: 'all', label: 'Tout' },
                  ] as Array<{ id: WatchedSubFilter; label: string }>
                ).map((sub) => {
                  const active = watchedSubFilter === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setWatchedSubFilter(sub.id)}
                      className={`min-h-[40px] px-4 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-[#E04F5F] text-white'
                          : 'bg-[#161922] text-[#9CA3B4] hover:text-[#F4F4F6] border border-white/[0.07]'
                      }`}
                    >
                      {sub.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {watchedDramas.length === 0 ? (
              <div className="py-16 text-center rounded-2xl bg-[#161922] border border-white/[0.07] px-5 space-y-2">
                <CheckCircle2 className="w-7 h-7 text-[#9CA3B4] mx-auto mb-1" />
                <p className="text-base font-medium text-[#F4F4F6]">Aucune série dans cette catégorie</p>
                <p className="text-sm text-[#9CA3B4] max-w-sm mx-auto">
                  Ouvrez la fiche d’un K-Drama pour suivre uniquement les épisodes déjà sortis ou marquer une
                  série terminée « Déjà vu ».
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {watchedDramas.map((drama) => {
                  const p = store.progressMap[drama.dramaId];
                  return (
                    <button
                      key={drama.dramaId}
                      type="button"
                      onClick={() => handleSelectDrama(drama)}
                      className="w-full text-left rounded-2xl bg-[#161922] border border-white/[0.08] hover:border-white/[0.18] p-4 flex items-center justify-between gap-4 transition-colors min-h-[76px]"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 text-xs text-[#9CA3B4]">
                          <span className="font-mono tabular-nums">
                            {p?.episodesWatched ?? 0}/{drama.releasedEpisodes} sortis · {drama.totalEpisodes} total
                          </span>
                          {p?.moodTag ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#D9A441]">{p.moodTag}</span>
                            </>
                          ) : null}
                          {p?.rewatchCount ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Revu {p.rewatchCount}×</span>
                            </>
                          ) : null}
                        </div>
                        <h3 className="font-display text-base font-semibold text-[#F4F4F6] truncate">
                          {drama.title}
                        </h3>
                        {p?.personalNote ? (
                          <p
                            className={`text-sm text-[#D1D5DB] leading-relaxed ${
                              watchedSubFilter === 'notes' ? 'whitespace-pre-line pt-0.5' : 'line-clamp-2'
                            }`}
                          >
                            {p.personalNote}
                          </p>
                        ) : (
                          <p className="text-xs text-[#9CA3B4] truncate">
                            {drama.genres.slice(0, 2).join(' · ')} · {drama.platform}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {p?.rating ? (
                          <span className="inline-flex items-center gap-1 text-sm font-mono tabular-nums text-[#D9A441]">
                            <Star className="w-4 h-4 fill-current" />
                            {p.rating}/5
                          </span>
                        ) : (
                          <span className="text-xs text-[#9CA3B4]">Noter</span>
                        )}
                        {p?.completedAt ? (
                          <span className="text-[11px] font-mono tabular-nums text-[#9CA3B4]">
                            {formatShortFrenchDate(p.completedAt)}
                          </span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {activeTab === 'alerts' ? (
          <AlertsView
            alerts={store.alerts}
            dramas={store.catalog}
            notificationPermission={store.notificationPermission}
            lastSyncAt={store.lastSyncAt}
            syncIntervalDays={store.syncIntervalDays}
            isSyncing={store.isSyncing}
            onEnableBrowserNotifications={store.enableBrowserNotifications}
            onSendTestNotification={store.sendTestNotification}
            onMarkAlertRead={store.markAlertRead}
            onMarkAllRead={store.markAllAlertsRead}
            onTriggerSync={() => store.syncWithAI(true)}
            onSelectDramaById={handleSelectById}
            onOpenAlert={handleOpenAlert}
          />
        ) : null}
      </main>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0E1015]/92 backdrop-blur-md border-t border-white/[0.08] pb-safe"
        aria-label="Navigation mobile"
      >
        <div className="grid grid-cols-4 h-16">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
                  active ? 'text-[#E04F5F]' : 'text-[#9CA3B4]'
                }`}
              >
                <span className="relative">
                  <Icon className={`w-[22px] h-[22px] ${active ? 'stroke-[2.3]' : 'stroke-[1.75]'}`} />
                  {item.badge ? (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#E04F5F] text-white text-[10px] font-mono tabular-nums flex items-center justify-center leading-none">
                      {item.badge > 9 ? '9+' : item.badge}
                    </span>
                  ) : null}
                </span>
                <span className="text-[10px] font-medium tracking-tight leading-none whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Drama detail sheet */}
      <DramaDetailSheet
        drama={selectedDrama}
        progress={selectedDrama ? store.progressMap[selectedDrama.dramaId] : undefined}
        isTranslating={store.isTranslating}
        onClose={() => setSelectedDramaId(null)}
        onSaveProgress={handleSaveProgressFromSheet}
        onTranslateSynopsis={store.translateDramaSynopsis}
      />

      {/* Transient toast */}
      {store.toastMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 -translate-x-1/2 bottom-20 lg:bottom-6 z-50 px-4 py-2.5 rounded-xl bg-[#1D212D] border border-white/15 text-sm text-[#F4F4F6] shadow-xl max-w-[92vw] text-center"
        >
          {store.toastMessage}
        </div>
      ) : null}

      <OfflineIndicator />

      <SignOutConfirmModal
        open={showSignOutConfirm}
        userEmail={store.user?.email || store.user?.displayName}
        busy={store.authBusy}
        onCancel={() => setShowSignOutConfirm(false)}
        onConfirm={async () => {
          await store.handleSignOut();
          setShowSignOutConfirm(false);
          setAllowLocalSession(false);
        }}
      />

      <SignInPromptModal
        open={Boolean(pendingSave)}
        actionLabel={pendingSave?.actionLabel}
        dramaTitle={pendingSave?.drama.title}
        busy={store.authBusy}
        onSignIn={() => {
          applyPendingAfterAuthRef.current = true;
          void store.handleSignIn();
        }}
        onContinueLocal={() => {
          const action = pendingSave;
          applyPendingAfterAuthRef.current = false;
          setPendingSave(null);
          setAllowLocalSession(true);
          if (action) {
            void store.saveProgress(action.drama, action.patch);
          }
        }}
        onCancel={() => {
          applyPendingAfterAuthRef.current = false;
          setPendingSave(null);
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <DramatequeApp />
    </ErrorBoundary>
  );
}
