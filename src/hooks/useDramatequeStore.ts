import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { INITIAL_ALERTS } from '../data/seedCatalog';
import {
  auth,
  consumeRedirectResult,
  db,
  getAuthErrorCode,
  getFriendlyAuthError,
  handleFirestoreError,
  isEmbeddedInIframe,
  OperationType,
  signInWithGoogle,
  signInWithGoogleRedirect,
  signOutUser,
} from '../firebase';
import {
  AirStatus,
  AlertType,
  WatchStatus,
  type EpisodeAlert,
  type GroundedSource,
  type KdramaItem,
  type ThreeMonthEntry,
  type UserDramaProgress,
} from '../types/kdrama';
import {
  getBrowserNotificationPermission,
  getThreeMonthWindow,
  isDailySyncDue,
  requestBrowserNotificationPermission,
  sendBrowserNotification,
} from '../utils/notifications';
import {
  buildFirestoreAlertPayload,
  buildFirestoreCatalogPayload,
  buildFirestoreProgressPayload,
  sanitizeId,
} from '../utils/validation';

const STORAGE_KEYS = {
  catalog: 'dramateque_catalog_v6_disjoint3m',
  library: 'dramateque_library_v1',
  months: 'dramateque_months_v6_disjoint3m',
  progress: 'dramateque_progress_v1',
  alerts: 'dramateque_alerts_v1',
  lastSync: 'dramateque_last_sync_v6_disjoint3m',
  sources: 'dramateque_sources_v2',
};

const SYNC_INTERVAL_DAYS = 1; // Daily automatic sync

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota failures
  }
}

function buildFallbackLibraryItem(progress: UserDramaProgress): KdramaItem {
  const totalEpisodes = Math.max(1, progress.totalEpisodes || progress.episodesWatched || 16);
  const releasedEpisodes =
    progress.status === WatchStatus.COMPLETED || progress.airStatus === AirStatus.ENDED
      ? totalEpisodes
      : Math.max(0, Math.min(totalEpisodes, progress.episodesWatched || 0));
  const yearMatch = progress.completedAt?.slice(0, 4) || progress.nextEpisodeDate?.slice(0, 4);
  const year = yearMatch && /^\d{4}$/.test(yearMatch) ? Number(yearMatch) : new Date().getFullYear();

  return {
    dramaId: progress.dramaId,
    title: progress.title || 'K-Drama',
    originalTitle: progress.originalTitle || '',
    year,
    airStatus: progress.airStatus || AirStatus.ENDED,
    totalEpisodes,
    releasedEpisodes,
    episodeDuration: '60 min',
    airDay: progress.airStatus === AirStatus.ENDED ? 'Terminé' : 'À confirmer',
    nextEpisodeDate: progress.nextEpisodeDate || '',
    platform: 'Streaming',
    network: 'Corée',
    genres: ['Drame'],
    cast: [],
    synopsis: 'Série conservée dans votre bibliothèque personnelle.',
    synopsisLang: 'fr',
    communityRating: '',
    sourceUrl: '',
    sourceTitle: '',
    posterTheme: 'slate',
    fetchedAt: progress.completedAt || new Date().toISOString(),
  };
}

function mergeLibraryDrama(existing: KdramaItem | undefined, incoming: KdramaItem): KdramaItem {
  if (!existing) return incoming;
  return {
    ...existing,
    ...incoming,
    showId: incoming.showId ?? existing.showId,
    imageUrl: incoming.imageUrl || existing.imageUrl,
    castDetails:
      Array.isArray(incoming.castDetails) && incoming.castDetails.length > 0
        ? incoming.castDetails
        : existing.castDetails,
    episodeAirdates:
      Array.isArray(incoming.episodeAirdates) && incoming.episodeAirdates.length > 0
        ? incoming.episodeAirdates
        : existing.episodeAirdates,
    alternateTitles:
      Array.isArray(incoming.alternateTitles) && incoming.alternateTitles.length > 0
        ? incoming.alternateTitles
        : existing.alternateTitles,
    cast: incoming.cast.length > 0 ? incoming.cast : existing.cast,
    genres: incoming.genres.length > 0 ? incoming.genres : existing.genres,
    releasedEpisodes: Math.max(incoming.releasedEpisodes, existing.releasedEpisodes),
    synopsis:
      incoming.synopsisLang === 'fr' && incoming.synopsis
        ? incoming.synopsis
        : existing.synopsisLang === 'fr' && existing.synopsis
          ? existing.synopsis
          : incoming.synopsis || existing.synopsis,
    synopsisLang:
      incoming.synopsisLang === 'fr' || existing.synopsisLang === 'fr' ? 'fr' : incoming.synopsisLang,
    communityRating: incoming.communityRating || existing.communityRating,
  };
}

export function useDramatequeStore() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const [months, setMonths] = useState<ThreeMonthEntry[]>(() =>
    readStorage<ThreeMonthEntry[]>(STORAGE_KEYS.months, getThreeMonthWindow()),
  );
  const [catalog, setCatalog] = useState<KdramaItem[]>(() =>
    readStorage<KdramaItem[]>(STORAGE_KEYS.catalog, []),
  );
  const [libraryMap, setLibraryMap] = useState<Record<string, KdramaItem>>(() =>
    readStorage<Record<string, KdramaItem>>(STORAGE_KEYS.library, {}),
  );
  const [progressMap, setProgressMap] = useState<Record<string, UserDramaProgress>>(() =>
    readStorage<Record<string, UserDramaProgress>>(STORAGE_KEYS.progress, {}),
  );
  const [alerts, setAlerts] = useState<EpisodeAlert[]>(() =>
    readStorage<EpisodeAlert[]>(STORAGE_KEYS.alerts, INITIAL_ALERTS),
  );
  const [lastSyncAt, setLastSyncAt] = useState<string>(() =>
    readStorage<string>(STORAGE_KEYS.lastSync, ''),
  );
  const [syncSources, setSyncSources] = useState<GroundedSource[]>(() =>
    readStorage<GroundedSource[]>(STORAGE_KEYS.sources, []),
  );

  const [isSyncing, setIsSyncing] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [syncError, setSyncError] = useState('');
  const [translationWarning, setTranslationWarning] = useState('');
  const [toastMessage, setToastMessage] = useState('');
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getBrowserNotificationPermission());

  const toastTimerRef = useRef<number | null>(null);
  const autoSyncAttemptedRef = useRef(false);
  const archivedToCloudRef = useRef<Set<string>>(new Set());

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToastMessage(''), 3400);
  }, []);

  // Auth listener + recover any pending redirect sign-in result
  useEffect(() => {
    let active = true;

    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      if (!active) return;
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        setAuthError('');
      }
    });

    consumeRedirectResult()
      .then((redirectUser) => {
        if (!active || !redirectUser) return;
        setUser(redirectUser);
        setAuthReady(true);
        setAuthError('');
        showToast('Connecté — synchronisation cloud active');
      })
      .catch((err) => {
        if (!active) return;
        const code = getAuthErrorCode(err);
        if (code && code !== 'auth/no-auth-event') {
          console.error('[DramaListe Redirect Auth Error]', code, err);
          setAuthError(getFriendlyAuthError(err));
        }
      });

    return () => {
      active = false;
      unsub();
    };
  }, [showToast]);

  // Persist local cache cleanly
  useEffect(() => {
    writeStorage(STORAGE_KEYS.catalog, catalog);
  }, [catalog]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.library, libraryMap);
  }, [libraryMap]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.months, months);
  }, [months]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.progress, progressMap);
  }, [progressMap]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.alerts, alerts);
  }, [alerts]);

  useEffect(() => {
    if (lastSyncAt) writeStorage(STORAGE_KEYS.lastSync, lastSyncAt);
  }, [lastSyncAt]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.sources, syncSources);
  }, [syncSources]);

  // Ensure user profile when authenticated
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid || !user) return;
    let cancelled = false;

    async function hydrateProfile() {
      const profilePath = `users/${uid}`;
      try {
        const profileRef = doc(db, 'users', uid!);
        const snap = await getDoc(profileRef);
        if (!snap.exists()) {
          await setDoc(profileRef, {
            userId: uid,
            displayName: (user!.displayName || 'Membre DramaListe').slice(0, 100),
            email: (user!.email || '').slice(0, 160),
            browserNotificationsEnabled: getBrowserNotificationPermission() === 'granted',
            syncIntervalDays: SYNC_INTERVAL_DAYS,
            lastCatalogSyncAt: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const data = snap.data();
          if (!cancelled && typeof data.lastCatalogSyncAt === 'string' && data.lastCatalogSyncAt) {
            setLastSyncAt((prev) => prev || data.lastCatalogSyncAt);
          }
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes('client is offline') || msg.includes('unavailable')) {
            console.warn('[DramaListe Profile Offline]', msg);
          } else {
            handleFirestoreError(err, OperationType.GET, profilePath);
          }
        }
      }
    }

    void hydrateProfile();
    return () => {
      cancelled = true;
    };
  }, [authReady, uid, user]);

  // Real-time bounded listeners for user's saved dramas & alerts
  useEffect(() => {
    if (!authReady || !uid) return;
    const dramasPath = `users/${uid}/dramas`;
    const qDramas = query(collection(db, dramasPath), where('ownerId', '==', uid), limit(200));

    const unsubDramas = onSnapshot(
      qDramas,
      (snapshot) => {
        if (snapshot.empty) return;
        const nextMap: Record<string, UserDramaProgress> = {};
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          const dramaId = String(d.dramaId || docSnap.id);
          nextMap[dramaId] = {
            dramaId,
            title: String(d.title || ''),
            originalTitle: String(d.originalTitle || ''),
            status: (d.status as UserDramaProgress['status']) || WatchStatus.TO_WATCH,
            isFavorite: Boolean(d.isFavorite),
            notifyNewEpisodes: Boolean(d.notifyNewEpisodes),
            episodesWatched: Number(d.episodesWatched) || 0,
            totalEpisodes: Number(d.totalEpisodes) || 16,
            rating: Number(d.rating) || 0,
            rewatchCount: Number(d.rewatchCount) || 0,
            completedAt: String(d.completedAt || ''),
            personalNote: String(d.personalNote || ''),
            moodTag: String(d.moodTag || ''),
            airStatus: (d.airStatus as AirStatus) || AirStatus.ENDED,
            nextEpisodeDate: String(d.nextEpisodeDate || ''),
          };
        });
        setProgressMap((prev) => ({ ...prev, ...nextMap }));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, dramasPath),
    );

    const alertsPath = `users/${uid}/alerts`;
    const qAlerts = query(collection(db, alertsPath), where('ownerId', '==', uid), limit(80));
    const unsubAlerts = onSnapshot(
      qAlerts,
      (snapshot) => {
        if (snapshot.empty) return;
        const list: EpisodeAlert[] = [];
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          list.push({
            alertId: String(d.alertId || docSnap.id),
            dramaId: String(d.dramaId || ''),
            dramaTitle: String(d.dramaTitle || ''),
            type: (d.type as AlertType) || AlertType.NEW_EPISODE,
            title: String(d.title || ''),
            message: String(d.message || ''),
            episodeNumber: Number(d.episodeNumber) || 0,
            isRead: Boolean(d.isRead),
            createdDate: String(d.createdDate || ''),
          });
        });
        list.sort((a, b) => new Date(b.createdDate).getTime() - new Date(a.createdDate).getTime());
        setAlerts(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, alertsPath),
    );

    const catalogPath = `users/${uid}/catalog`;
    const qCatalog = query(collection(db, catalogPath), where('ownerId', '==', uid), limit(200));
    const unsubCatalog = onSnapshot(
      qCatalog,
      (snapshot) => {
        if (snapshot.empty) return;
        setLibraryMap((prev) => {
          const next = { ...prev };
          snapshot.forEach((docSnap) => {
            const d = docSnap.data();
            const dramaId = String(d.dramaId || docSnap.id);
            const fromCloud: KdramaItem = {
              dramaId,
              title: String(d.title || 'K-Drama'),
              originalTitle: String(d.originalTitle || ''),
              year: Number(d.year) || new Date().getFullYear(),
              airStatus: (d.airStatus as AirStatus) || AirStatus.ENDED,
              totalEpisodes: Number(d.totalEpisodes) || 16,
              releasedEpisodes: Number(d.releasedEpisodes) || 0,
              episodeDuration: String(d.episodeDuration || '60 min'),
              airDay: String(d.airDay || 'À confirmer'),
              nextEpisodeDate: String(d.nextEpisodeDate || ''),
              platform: String(d.platform || 'Streaming'),
              network: String(d.network || 'Corée'),
              genres: Array.isArray(d.genres) ? d.genres.map(String) : ['Drame'],
              cast: Array.isArray(d.cast) ? d.cast.map(String) : [],
              synopsis: String(d.synopsis || ''),
              communityRating: String(d.communityRating || ''),
              sourceUrl: String(d.sourceUrl || ''),
              sourceTitle: String(d.sourceTitle || ''),
              posterTheme: (d.posterTheme as KdramaItem['posterTheme']) || 'slate',
              fetchedAt: String(d.fetchedAt || ''),
            };
            // Keep richer local fields (imageUrl, castDetails, showId, episodeAirdates) when present
            next[dramaId] = mergeLibraryDrama(fromCloud, prev[dramaId] ? prev[dramaId] : fromCloud);
          });
          return next;
        });
      },
      (err) => handleFirestoreError(err, OperationType.LIST, catalogPath),
    );

    return () => {
      unsubDramas();
      unsubAlerts();
      unsubCatalog();
    };
  }, [authReady, uid]);

  // Self-heal: automatically archive any drama from the current 3-month catalog that the user has tracked
  // so it stays forever in Favoris / Déjà vus even after the month rolls over (without altering Découvrir)
  useEffect(() => {
    const trackedInCatalog = catalog.filter((d) => Boolean(progressMap[d.dramaId]));
    if (trackedInCatalog.length === 0) return;

    setLibraryMap((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const item of trackedInCatalog) {
        const existing = prev[item.dramaId];
        if (!existing || existing.fetchedAt !== item.fetchedAt || (!existing.castDetails && item.castDetails)) {
          next[item.dramaId] = mergeLibraryDrama(existing, item);
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    if (uid) {
      for (const item of trackedInCatalog) {
        const archiveKey = `${uid}:${item.dramaId}`;
        if (archivedToCloudRef.current.has(archiveKey)) continue;
        archivedToCloudRef.current.add(archiveKey);
        const payload = buildFirestoreCatalogPayload(uid, item);
        void setDoc(doc(db, 'users', uid, 'catalog', payload.dramaId), {
          ...payload,
          updatedAt: serverTimestamp(),
        }).catch(() => {
          archivedToCloudRef.current.delete(archiveKey);
        });
      }
    }
  }, [catalog, progressMap, uid]);

  // Persist a drama into the personal library (never mutates the 3-month Découvrir catalog)
  const saveToLibrary = useCallback(
    async (drama: KdramaItem) => {
      setLibraryMap((prev) => ({
        ...prev,
        [drama.dramaId]: mergeLibraryDrama(prev[drama.dramaId], drama),
      }));

      if (uid) {
        const payload = buildFirestoreCatalogPayload(uid, drama);
        const path = `users/${uid}/catalog/${payload.dramaId}`;
        archivedToCloudRef.current.add(`${uid}:${drama.dramaId}`);
        try {
          await setDoc(doc(db, 'users', uid, 'catalog', payload.dramaId), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          archivedToCloudRef.current.delete(`${uid}:${drama.dramaId}`);
          handleFirestoreError(err, OperationType.WRITE, path);
        }
      }
    },
    [uid],
  );

  // Persist a single alert
  const pushAlert = useCallback(
    async (alert: EpisodeAlert) => {
      setAlerts((prev) => {
        const filtered = prev.filter((a) => a.alertId !== alert.alertId);
        return [alert, ...filtered].slice(0, 80);
      });
      if (uid) {
        const path = `users/${uid}/alerts/${sanitizeId(alert.alertId, 'alert')}`;
        try {
          const payload = buildFirestoreAlertPayload(uid, alert);
          await setDoc(doc(db, 'users', uid, 'alerts', payload.alertId), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, path);
        }
      }
    },
    [uid],
  );

  // Save/update drama progress with STRICT released-episodes safety guard!
  const saveProgress = useCallback(
    async (drama: KdramaItem, patch: Partial<UserDramaProgress>) => {
      const existing = progressMap[drama.dramaId];
      const maxReleased = Math.max(0, Math.min(drama.totalEpisodes, drama.releasedEpisodes));
      const allReleased = maxReleased >= drama.totalEpisodes && drama.totalEpisodes > 0;

      const requestedStatus = patch.status ?? existing?.status ?? WatchStatus.TO_WATCH;
      let safeStatus = requestedStatus;
      let safeWatched = patch.episodesWatched ?? existing?.episodesWatched ?? 0;

      // Never allow marking unreleased episodes as watched
      if (safeWatched > maxReleased) {
        safeWatched = maxReleased;
      }
      if (safeWatched < 0) safeWatched = 0;

      // Guard against false "Déjà vu" when not all episodes are released yet
      if (requestedStatus === WatchStatus.COMPLETED && !allReleased) {
        if (maxReleased === 0) {
          safeStatus = WatchStatus.TO_WATCH;
          safeWatched = 0;
          showToast('Série pas encore diffusée — impossible de marquer « Déjà vu »');
        } else {
          safeStatus = WatchStatus.WATCHING;
          safeWatched = maxReleased;
          showToast(`À jour : ${maxReleased}/${drama.totalEpisodes} épisodes sortis`);
        }
      }

      // If watching/all-released reaches totalEpisodes automatically mark completed
      if (allReleased && safeWatched >= drama.totalEpisodes && patch.episodesWatched !== undefined) {
        safeStatus = WatchStatus.COMPLETED;
      }

      const merged: UserDramaProgress = {
        dramaId: drama.dramaId,
        title: drama.title,
        originalTitle: drama.originalTitle,
        status: safeStatus,
        isFavorite: patch.isFavorite ?? existing?.isFavorite ?? false,
        notifyNewEpisodes: patch.notifyNewEpisodes ?? existing?.notifyNewEpisodes ?? false,
        episodesWatched: safeWatched,
        totalEpisodes: drama.totalEpisodes,
        rating: patch.rating ?? existing?.rating ?? 0,
        rewatchCount: patch.rewatchCount ?? existing?.rewatchCount ?? 0,
        completedAt:
          safeStatus === WatchStatus.COMPLETED
            ? patch.completedAt || existing?.completedAt || new Date().toISOString()
            : existing?.completedAt || '',
        personalNote: patch.personalNote ?? existing?.personalNote ?? '',
        moodTag: patch.moodTag ?? existing?.moodTag ?? '',
        airStatus: drama.airStatus,
        nextEpisodeDate: drama.nextEpisodeDate,
      };

      setProgressMap((prev) => ({ ...prev, [drama.dramaId]: merged }));
      // Archive into personal library (Favoris / Déjà vus) without ever leaking into Découvrir
      void saveToLibrary(drama);

      // Emit helpful milestone / toast messages
      if (merged.status === WatchStatus.COMPLETED && existing?.status !== WatchStatus.COMPLETED) {
        showToast(`${drama.title} marqué « Déjà vu »`);
        void pushAlert({
          alertId: sanitizeId(`done-${drama.dramaId}`, 'alert'),
          dramaId: drama.dramaId,
          dramaTitle: drama.title,
          type: AlertType.COMPLETED_MILESTONE,
          title: 'Série terminée',
          message: `Vous avez terminé les ${drama.totalEpisodes} épisodes de ${drama.title}.`,
          episodeNumber: drama.totalEpisodes,
          isRead: false,
          createdDate: new Date().toISOString(),
        });
      } else if (patch.isFavorite !== undefined && patch.isFavorite !== existing?.isFavorite) {
        showToast(patch.isFavorite ? 'Ajouté aux favoris' : 'Retiré des favoris');
      } else if (
        patch.notifyNewEpisodes !== undefined &&
        patch.notifyNewEpisodes !== existing?.notifyNewEpisodes
      ) {
        showToast(
          patch.notifyNewEpisodes
            ? `Alertes activées pour ${drama.title}`
            : `Alertes désactivées pour ${drama.title}`,
        );
      } else if (patch.personalNote !== undefined) {
        showToast('Note enregistrée dans Déjà vus › Notes');
      } else if (patch.rewatchCount !== undefined && patch.rewatchCount > (existing?.rewatchCount ?? 0)) {
        showToast(`Revisionnage enregistré (${patch.rewatchCount})`);
      }

      if (uid) {
        const docId = sanitizeId(drama.dramaId, 'drama');
        const path = `users/${uid}/dramas/${docId}`;
        try {
          const payload = buildFirestoreProgressPayload(uid, merged);
          await setDoc(doc(db, 'users', uid, 'dramas', docId), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, path);
        }
      }
    },
    [progressMap, pushAlert, saveToLibrary, showToast, uid],
  );

  // Add dramas directly to the personal library without polluting the 3-month Découvrir window
  const addCatalogDramas = useCallback(
    async (items: KdramaItem[]) => {
      if (!items.length) return;
      for (const item of items) {
        await saveToLibrary(item);
      }
      showToast(`${items.length} K-Drama${items.length > 1 ? 's' : ''} ajouté${items.length > 1 ? 's' : ''}`);
    },
    [saveToLibrary, showToast],
  );

  // Live inline search helper (called automatically by the single search bar, no separate button/modal)
  const searchCatalogLive = useCallback(
    async (queryText: string, signal?: AbortSignal): Promise<KdramaItem[]> => {
      const cleaned = queryText.trim();
      if (cleaned.length < 2) return [];
      const resp = await fetch('/api/kdrama/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: cleaned }),
        signal,
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data?.error || 'Erreur lors de la recherche en direct.');
      }
      return Array.isArray(data.dramas) ? (data.dramas as KdramaItem[]) : [];
    },
    [],
  );

  // Retry French synopsis translation on demand via 2nd free Gemini AI (Flash-Lite)
  const translateDramaSynopsis = useCallback(
    async (drama: KdramaItem) => {
      const sourceText = drama.summaryEn || drama.synopsis;
      if (!sourceText || isTranslating) return;
      setIsTranslating(true);
      try {
        const resp = await fetch('/api/kdrama/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: [{ id: drama.dramaId, text: sourceText }] }),
        });
        const data = await resp.json();
        const translated = data?.translations?.[drama.dramaId];
        if (typeof translated === 'string' && translated.trim()) {
          setCatalog((prev) =>
            prev.map((d) =>
              d.dramaId === drama.dramaId
                ? { ...d, synopsis: translated, synopsisLang: 'fr' }
                : d,
            ),
          );
          setLibraryMap((prev) =>
            prev[drama.dramaId]
              ? {
                  ...prev,
                  [drama.dramaId]: {
                    ...prev[drama.dramaId],
                    synopsis: translated,
                    synopsisLang: 'fr',
                  },
                }
              : prev,
          );
          showToast('Synopsis traduit en français');
        } else if (data?.warning) {
          showToast(data.warning);
        } else {
          showToast('Traduction indisponible pour le moment');
        }
      } catch {
        showToast('Erreur réseau lors de la traduction');
      } finally {
        setIsTranslating(false);
      }
    },
    [isTranslating, showToast],
  );

  // Mark alerts read
  const markAlertRead = useCallback(
    async (alertId: string) => {
      setAlerts((prev) => prev.map((a) => (a.alertId === alertId ? { ...a, isRead: true } : a)));
      if (uid) {
        const safeId = sanitizeId(alertId, 'alert');
        try {
          await updateDoc(doc(db, 'users', uid, 'alerts', safeId), {
            isRead: true,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // ignore if alert was local-only
        }
      }
    },
    [uid],
  );

  const markAllAlertsRead = useCallback(async () => {
    const unread = alerts.filter((a) => !a.isRead);
    setAlerts((prev) => prev.map((a) => ({ ...a, isRead: true })));
    if (uid) {
      await Promise.all(
        unread.map(async (alert) => {
          try {
            await updateDoc(doc(db, 'users', uid, 'alerts', sanitizeId(alert.alertId, 'alert')), {
              isRead: true,
              updatedAt: serverTimestamp(),
            });
          } catch {
            // ignore
          }
        }),
      );
    }
  }, [alerts, uid]);

  // Trigger DAILY packed 3-month catalog refresh (TVMaze free + Gemini Flash-Lite FR translator)
  const syncWithAI = useCallback(
    async (force = false) => {
      if (isSyncing) return;
      setIsSyncing(true);
      setSyncError('');
      setTranslationWarning('');
      try {
        const resp = await fetch('/api/kdrama/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ force }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data?.error || 'Impossible de synchroniser le catalogue.');
        }

        const fetchedDramas: KdramaItem[] = Array.isArray(data.dramas) ? data.dramas : [];
        const fetchedMonths: ThreeMonthEntry[] = Array.isArray(data.months)
          ? data.months
          : getThreeMonthWindow();
        const fetchedSources: GroundedSource[] = Array.isArray(data.sources) ? data.sources : [];
        const syncedAt = typeof data.syncedAt === 'string' ? data.syncedAt : new Date().toISOString();

        // Detect newly released episodes on dramas the user tracks with notifications enabled
        for (const incoming of fetchedDramas) {
          const prevDrama = catalog.find((c) => c.dramaId === incoming.dramaId);
          const prog = progressMap[incoming.dramaId];
          if (
            prog?.notifyNewEpisodes &&
            incoming.releasedEpisodes > 0 &&
            (!prevDrama || incoming.releasedEpisodes > prevDrama.releasedEpisodes)
          ) {
            const epNum = incoming.releasedEpisodes;
            const title = `Nouvel épisode disponible · ${incoming.title}`;
            const message = `L’épisode ${epNum}/${incoming.totalEpisodes} est sorti sur ${incoming.platform}.`;
            void pushAlert({
              alertId: sanitizeId(`ep-${incoming.dramaId}-${epNum}`, 'alert'),
              dramaId: incoming.dramaId,
              dramaTitle: incoming.title,
              type: AlertType.NEW_EPISODE,
              title,
              message,
              episodeNumber: epNum,
              isRead: false,
              createdDate: syncedAt,
            });
            sendBrowserNotification(title, message);
          }
        }

        // Replace main discovery list strictly with the 3-month window catalog (Passé / Présent / Futur)
        setCatalog(fetchedDramas);
        // Keep tracked dramas inside the personal library fresh without removing older months' series
        setLibraryMap((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const incoming of fetchedDramas) {
            if (prev[incoming.dramaId] || progressMap[incoming.dramaId]) {
              next[incoming.dramaId] = mergeLibraryDrama(prev[incoming.dramaId], incoming);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
        setMonths(fetchedMonths);
        setSyncSources(fetchedSources);
        setLastSyncAt(syncedAt);
        if (typeof data.translationWarning === 'string' && data.translationWarning) {
          setTranslationWarning(data.translationWarning);
        }

        const syncSummaryTitle = 'Programme 3 mois actualisé';
        const syncSummaryMsg = `${fetchedDramas.length} K-Dramas sur ${fetchedMonths.map((m) => m.label).join(', ')}. Mise à jour automatique quotidienne.`;
        void pushAlert({
          alertId: sanitizeId(`sync-${syncedAt.slice(0, 10)}`, 'alert'),
          dramaId: 'catalog-sync',
          dramaTitle: 'DramaListe',
          type: AlertType.AI_SYNC,
          title: syncSummaryTitle,
          message: syncSummaryMsg,
          episodeNumber: 0,
          isRead: false,
          createdDate: syncedAt,
        });
        sendBrowserNotification(syncSummaryTitle, syncSummaryMsg);

        if (uid) {
          try {
            await updateDoc(doc(db, 'users', uid), {
              lastCatalogSyncAt: syncedAt,
              updatedAt: serverTimestamp(),
            });
          } catch {
            // profile might not exist yet
          }
        }

        showToast(`${fetchedDramas.length} K-Dramas sur 3 mois chargés`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erreur lors de la synchronisation quotidienne.';
        setSyncError(msg);
      } finally {
        setIsSyncing(false);
      }
    },
    [catalog, isSyncing, progressMap, pushAlert, showToast, uid],
  );

  // Automatic DAILY refresh: run once when opening the app on a new day (or first load of v2 3-month catalog)
  useEffect(() => {
    if (!authReady || autoSyncAttemptedRef.current || isSyncing) return;
    if (isDailySyncDue(lastSyncAt)) {
      autoSyncAttemptedRef.current = true;
      void syncWithAI(false);
    }
  }, [authReady, isSyncing, lastSyncAt, syncWithAI]);

  const enableBrowserNotifications = useCallback(async () => {
    const perm = await requestBrowserNotificationPermission();
    setNotificationPermission(perm);
    if (perm === 'granted') {
      sendBrowserNotification(
        'DramaListe · Alertes activées',
        'Vous recevrez une notification dès qu’un nouvel épisode de vos favoris sort.',
      );
      showToast('Notifications navigateur activées');
      if (uid) {
        try {
          await updateDoc(doc(db, 'users', uid), {
            browserNotificationsEnabled: true,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // ignore
        }
      }
    } else if (perm === 'denied') {
      showToast('Notifications bloquées par le navigateur');
    }
  }, [showToast, uid]);

  const sendTestNotification = useCallback(() => {
    const ongoing = catalog.find((d) => d.airStatus === AirStatus.ONGOING) || catalog[0];
    if (!ongoing) {
      showToast('Catalogue en cours de chargement');
      return;
    }
    const title = `Alerte épisode · ${ongoing.title}`;
    const message = `Épisode ${ongoing.releasedEpisodes || 1}/${ongoing.totalEpisodes} suivi sur ${ongoing.platform}.`;
    const sent = sendBrowserNotification(title, message);
    void pushAlert({
      alertId: sanitizeId(`test-${Date.now()}`, 'alert'),
      dramaId: ongoing.dramaId,
      dramaTitle: ongoing.title,
      type: AlertType.NEW_EPISODE,
      title,
      message,
      episodeNumber: ongoing.releasedEpisodes || 1,
      isRead: false,
      createdDate: new Date().toISOString(),
    });
    showToast(sent ? 'Notification envoyée' : 'Alerte ajoutée au fil');
  }, [catalog, pushAlert, showToast]);

  const handleSignIn = useCallback(async () => {
    setAuthBusy(true);
    setAuthError('');
    try {
      const signedInUser = await signInWithGoogle();
      setUser(signedInUser);
      setAuthReady(true);
      showToast('Connecté — synchronisation cloud active');
    } catch (err) {
      const code = getAuthErrorCode(err);
      console.error('[DramaListe Auth Error]', code || err);
      setAuthError(getFriendlyAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  }, [showToast]);

  const handleSignInRedirect = useCallback(async () => {
    if (isEmbeddedInIframe()) {
      setAuthError(
        'La connexion par redirection ne fonctionne pas dans l’aperçu intégré. Ouvrez le lien partagé dans Chrome puis réessayez.',
      );
      return;
    }
    setAuthBusy(true);
    setAuthError('');
    try {
      await signInWithGoogleRedirect();
    } catch (err) {
      const code = getAuthErrorCode(err);
      console.error('[DramaListe Redirect Start Error]', code || err);
      setAuthError(getFriendlyAuthError(err));
      setAuthBusy(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOutUser();
      showToast('Déconnecté');
    } finally {
      setAuthBusy(false);
    }
  }, [showToast]);

  // Unified personal library list for Favoris / Déjà vus / Alertes (never leaks into Découvrir)
  const libraryDramas = useMemo(() => {
    const byId = new Map<string, KdramaItem>();

    // Start with archived personal library items
    for (const [id, item] of Object.entries(libraryMap)) {
      byId.set(id, item);
    }

    // Overlay fresher metadata from the active 3-month catalog
    for (const item of catalog) {
      byId.set(item.dramaId, mergeLibraryDrama(byId.get(item.dramaId), item));
    }

    // Guarantee even legacy tracked entries with no cached metadata remain visible
    for (const [id, progress] of Object.entries(progressMap)) {
      if (!byId.has(id)) {
        byId.set(id, buildFallbackLibraryItem(progress));
      }
    }

    return Array.from(byId.values());
  }, [catalog, libraryMap, progressMap]);

  const stats = useMemo(() => {
    const values = Object.values(progressMap);
    return {
      favoritesCount: values.filter((p) => p.isFavorite).length,
      completedCount: values.filter((p) => p.status === WatchStatus.COMPLETED).length,
      watchingCount: values.filter((p) => p.status === WatchStatus.WATCHING).length,
      totalEpisodesWatched: values.reduce((acc, p) => acc + (p.episodesWatched || 0), 0),
      unreadAlertsCount: alerts.filter((a) => !a.isRead).length,
    };
  }, [alerts, progressMap]);

  return {
    authReady,
    user,
    authBusy,
    catalog,
    libraryMap,
    libraryDramas,
    months,
    progressMap,
    alerts,
    lastSyncAt,
    syncIntervalDays: SYNC_INTERVAL_DAYS,
    syncSources,
    isSyncing,
    isTranslating,
    syncError,
    translationWarning,
    toastMessage,
    notificationPermission,
    stats,
    saveProgress,
    addCatalogDramas,
    searchCatalogLive,
    translateDramaSynopsis,
    markAlertRead,
    markAllAlertsRead,
    syncWithAI,
    enableBrowserNotifications,
    sendTestNotification,
    handleSignIn,
    handleSignInRedirect,
    handleSignOut,
    authError,
    canUseRedirectAuth: !isEmbeddedInIframe(),
    clearAuthError: () => setAuthError(''),
    clearSyncError: () => setSyncError(''),
  };
}
