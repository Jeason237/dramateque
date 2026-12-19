import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { Readable } from 'stream';
import type { ReadableStream as WebReadableStream } from 'stream/web';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const TVMAZE_BASE = 'https://api.tvmaze.com';

// Lightweight free-tier Gemini client dedicated strictly to French synopsis translation (no google_search tool)
const geminiAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const GENRE_FR: Record<string, string> = {
  Drama: 'Drame',
  Romance: 'Romance',
  Comedy: 'Comédie',
  Thriller: 'Thriller',
  Action: 'Action',
  Crime: 'Policier',
  Mystery: 'Mystère',
  Fantasy: 'Fantastique',
  Supernatural: 'Surnaturel',
  History: 'Historique',
  Historical: 'Historique',
  Legal: 'Juridique',
  Medical: 'Médical',
  Music: 'Musique',
  Family: 'Famille',
  Horror: 'Horreur',
  'Science-Fiction': 'Sci-Fi',
  Adventure: 'Aventure',
  Sports: 'Sport',
  'Slice of Life': 'Tranche de vie',
  Suspense: 'Suspense',
};

const DAY_FR: Record<string, string> = {
  Monday: 'Lun',
  Tuesday: 'Mar',
  Wednesday: 'Mer',
  Thursday: 'Jeu',
  Friday: 'Ven',
  Saturday: 'Sam',
  Sunday: 'Dim',
};

interface TvMazeEpisode {
  id?: number;
  name?: string;
  number?: number;
  season?: number;
  airdate?: string;
}

interface TvMazeCastEntry {
  person?: {
    name?: string;
    image?: { medium?: string; original?: string } | null;
  };
  character?: { name?: string } | null;
}

interface CastMember {
  name: string;
  character?: string;
  imageUrl?: string;
}

interface TvMazeAka {
  name?: string;
  country?: { code?: string; name?: string } | null;
}

interface TvMazeShow {
  id: number;
  url?: string;
  name?: string;
  type?: string;
  language?: string;
  genres?: string[];
  status?: string;
  runtime?: number | null;
  averageRuntime?: number | null;
  premiered?: string | null;
  officialSite?: string | null;
  schedule?: { time?: string; days?: string[] };
  rating?: { average?: number | null };
  network?: { name?: string; country?: { code?: string; name?: string } } | null;
  webChannel?: { name?: string; country?: { code?: string; name?: string } | null } | null;
  image?: { medium?: string; original?: string } | null;
  externals?: { imdb?: string | null } | null;
  summary?: string | null;
  _embedded?: {
    episodes?: TvMazeEpisode[];
    cast?: TvMazeCastEntry[];
    nextepisode?: TvMazeEpisode | null;
    akas?: TvMazeAka[];
  };
}

interface TvMazeSearchEntry {
  score?: number;
  show: TvMazeShow;
}

interface TvMazeScheduleEntry {
  id: number;
  airdate?: string;
  show?: TvMazeShow;
  _embedded?: { show?: TvMazeShow };
}

interface MonthMeta {
  key: string;
  label: string;
  role: 'past' | 'current' | 'future';
  roleLabel: string;
}

interface MappedDrama {
  dramaId: string;
  showId?: number;
  title: string;
  originalTitle: string;
  alternateTitles: string[];
  year: number;
  airStatus: 'ongoing' | 'upcoming' | 'ended';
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
  summaryEn: string;
  synopsisLang: 'fr' | 'en';
  communityRating: string;
  sourceUrl: string;
  sourceTitle: string;
  posterTheme: string;
  imageUrl?: string;
  fetchedAt: string;
  episodeAirdates: Array<{ number: number; airdate: string; title?: string }>;
  premiereDate: string;
  premiereMonth: string;
  activeMonths: string[];
  monthEvents: Array<{ month: string; episodesCount: number; firstAirdate: string; lastAirdate: string }>;
}

const POSTER_THEMES = ['jeju', 'melodrama', 'palace', 'youth', 'thriller', 'noir', 'crimson', 'slate'] as const;

// In-memory translation cache (dramaId -> French synopsis) to avoid ever translating twice
const translationCache = new Map<string, string>();

// Tiny per-tconst IMDb rating cache (24h TTL) — avoids holding 1.74M rows in RAM (>512 MB OOM on free hosts)
const imdbRatingsCache = new Map<string, { rating: string; cachedAt: number }>();
const imdbIdLookupCache = new Map<string, string>(); // `${title}|${year}` -> tconst or ''
const IMDB_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

// Lean in-memory cast cache (24h TTL, capped at 300 entries for free-tier RAM)
const castCache = new Map<string, { items: CastMember[]; cachedAt: number }>();
const CAST_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CAST_CACHE_MAX_ENTRIES = 300;

function sanitizeCastImageUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('http://static.tvmaze.com/')) {
    return trimmed.replace(/^http:\/\//, 'https://');
  }
  return undefined;
}

function extractCastDetails(entries: TvMazeCastEntry[] | undefined): CastMember[] {
  if (!Array.isArray(entries)) return [];
  const seen = new Set<string>();
  const result: CastMember[] = [];
  for (const entry of entries) {
    const name = entry.person?.name?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const character = entry.character?.name?.trim() || undefined;
    const imageUrl = sanitizeCastImageUrl(entry.person?.image?.medium || entry.person?.image?.original);
    result.push({
      name: name.slice(0, 80),
      ...(character ? { character: character.slice(0, 80) } : {}),
      ...(imageUrl ? { imageUrl } : {}),
    });
    if (result.length >= 12) break;
  }
  return result;
}

function setCastCacheEntry(key: string, items: CastMember[]) {
  if (castCache.size >= CAST_CACHE_MAX_ENTRIES) {
    const oldestKey = castCache.keys().next().value;
    if (oldestKey) castCache.delete(oldestKey);
  }
  castCache.set(key, { items, cachedAt: Date.now() });
}

async function streamImdbRatingsForIds(targetIds: Set<string>): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (targetIds.size === 0) return found;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const resp = await fetch('https://datasets.imdbws.com/title.ratings.tsv.gz', {
      signal: controller.signal,
      headers: { 'User-Agent': 'DramaListeApp/1.0' },
    });
    if (!resp.ok || !resp.body) {
      return found;
    }

    const nodeStream = Readable.fromWeb(resp.body as unknown as WebReadableStream<Uint8Array>);
    const gunzip = zlib.createGunzip();
    nodeStream.on('error', () => gunzip.destroy());
    const rl = readline.createInterface({
      input: nodeStream.pipe(gunzip),
      crlfDelay: Infinity,
    });

    let remaining = targetIds.size;
    let isHeader = true;
    for await (const line of rl) {
      if (isHeader) {
        isHeader = false;
        continue;
      }
      const tab1 = line.indexOf('\t');
      if (tab1 === -1) continue;
      const tconst = line.slice(0, tab1);
      if (!targetIds.has(tconst)) continue;
      const tab2 = line.indexOf('\t', tab1 + 1);
      if (tab2 === -1) continue;
      const avg = line.slice(tab1 + 1, tab2);
      if (avg) {
        found.set(tconst, `${avg}/10`);
      }
      remaining -= 1;
      if (remaining <= 0) {
        break;
      }
    }

    rl.close();
    gunzip.destroy();
    nodeStream.destroy();
    return found;
  } catch (err) {
    console.error('[DramaListe IMDb Ratings Error]', err instanceof Error ? err.message : err);
    return found;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveImdbIdByTitle(title: string, year: number): Promise<string> {
  const normalizedTitle = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  const cacheKey = `${normalizedTitle}|${year}`;
  if (imdbIdLookupCache.has(cacheKey)) {
    return imdbIdLookupCache.get(cacheKey)!;
  }
  try {
    const firstChar = /^[a-z0-9]/.test(normalizedTitle) ? normalizedTitle[0] : 'x';
    const url = `https://v3.sg.media-imdb.com/suggestion/${firstChar}/${encodeURIComponent(normalizedTitle)}.json`;
    const data = await fetchJson<{
      d?: Array<{ id?: string; l?: string; qid?: string; y?: number }>;
    }>(url, 5000);
    const hit = (data.d ?? []).find((item) => {
      if (!item.id || !item.l) return false;
      if (item.qid !== 'tvSeries' && item.qid !== 'tvMiniSeries') return false;
      const cand = item.l
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
      if (cand !== normalizedTitle) return false;
      if (item.y && Math.abs(item.y - year) > 1) return false;
      return true;
    });
    const resolved = hit?.id ?? '';
    imdbIdLookupCache.set(cacheKey, resolved);
    return resolved;
  } catch {
    return '';
  }
}

async function applyImdbRatings(
  entries: Array<{ drama: MappedDrama; imdbExternalId?: string | null }>,
): Promise<void> {
  if (entries.length === 0) return;

  const now = Date.now();
  const resolved: Array<{ drama: MappedDrama; tconst: string }> = [];
  const missingIds = new Set<string>();

  await runWithConcurrency(entries, 8, async ({ drama, imdbExternalId }) => {
    let tconst = imdbExternalId?.trim() || '';
    if (!tconst) {
      tconst = await resolveImdbIdByTitle(drama.title, drama.year);
    }
    if (!tconst) return;
    resolved.push({ drama, tconst });
    const cached = imdbRatingsCache.get(tconst);
    if (cached && now - cached.cachedAt < IMDB_CACHE_TTL_MS) {
      if (cached.rating) drama.communityRating = cached.rating;
    } else {
      missingIds.add(tconst);
    }
  });

  if (missingIds.size === 0) return;

  const fetched = await streamImdbRatingsForIds(missingIds);
  for (const id of missingIds) {
    imdbRatingsCache.set(id, { rating: fetched.get(id) ?? '', cachedAt: now });
  }
  for (const { drama, tconst } of resolved) {
    const rating = fetched.get(tconst);
    if (rating) {
      drama.communityRating = rating;
    }
  }
}

// In-memory daily catalog cache (invalidated when date changes or forced)
let dailyCatalogCache: {
  dayKey: string;
  cachedAt: number;
  payload: {
    dramas: MappedDrama[];
    months: MonthMeta[];
    sources: Array<{ url: string; title: string }>;
    syncedAt: string;
    nextSyncAt: string;
    translationWarning?: string;
    provider: string;
  };
} | null = null;

function slugifyId(input: string): string {
  const cleaned = input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || `kdrama-${Date.now()}`;
}

function stripHtml(html: string | null | undefined): string {
  if (!html) return '';
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function getThreeMonthWindow(referenceDate = new Date()): {
  months: MonthMeta[];
  keys: Set<string>;
} {
  const fmt = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: 'numeric' });
  const build = (offset: number, role: MonthMeta['role'], roleLabel: string): MonthMeta => {
    const d = new Date(Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth() + offset, 15));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const rawLabel = fmt.format(d);
    const label = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
    return { key: `${y}-${m}`, label, role, roleLabel };
  };
  const months = [
    build(-1, 'past', 'Passé'),
    build(0, 'current', 'Présent'),
    build(1, 'future', 'Futur'),
  ];
  return { months, keys: new Set(months.map((m) => m.key)) };
}

function buildAllDatesForThreeMonths(months: MonthMeta[]): string[] {
  const dates: string[] = [];
  for (const meta of months) {
    const [yStr, mStr] = meta.key.split('-');
    const year = Number(yStr);
    const monthIdx = Number(mStr) - 1;
    const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
    // Query every single day so short web dramas & single-day drops are never skipped
    for (let day = 1; day <= daysInMonth; day += 1) {
      dates.push(`${meta.key}-${String(day).padStart(2, '0')}`);
    }
  }
  return dates;
}

function isKoreanShow(show: TvMazeShow | undefined): show is TvMazeShow {
  if (!show || !show.id) return false;
  const lang = (show.language || '').toLowerCase();
  const netCountry = show.network?.country?.code?.toUpperCase();
  const webCountry = show.webChannel?.country?.code?.toUpperCase();
  return lang === 'korean' || netCountry === 'KR' || webCountry === 'KR';
}

function isScriptedDrama(show: TvMazeShow): boolean {
  const t = (show.type || '').toLowerCase();
  if (!t) return true;
  if (
    t.includes('reality') ||
    t.includes('variety') ||
    t.includes('talk') ||
    t.includes('news') ||
    t.includes('game') ||
    t.includes('documentary')
  ) {
    return false;
  }
  return t === 'scripted' || t === 'animation';
}

function translateGenres(genres: string[] | undefined): string[] {
  if (!Array.isArray(genres) || genres.length === 0) return ['Drame'];
  const mapped = genres
    .map((g) => GENRE_FR[g] || g.trim())
    .filter(Boolean)
    .slice(0, 6);
  return mapped.length > 0 ? mapped : ['Drame'];
}

function formatAirDays(days: string[] | undefined, airStatus: 'ongoing' | 'upcoming' | 'ended'): string {
  if (airStatus === 'ended') return 'Diffusé';
  if (!Array.isArray(days) || days.length === 0) {
    return airStatus === 'upcoming' ? 'À confirmer' : 'Hebdomadaire';
  }
  return days
    .map((d) => DAY_FR[d] || d)
    .slice(0, 3)
    .join('–');
}

function inferPosterTheme(genres: string[], seedIndex = 0): string {
  const joined = genres.join(' ').toLowerCase();
  if (joined.includes('histor') || joined.includes('fantast') || joined.includes('surnatur')) return 'palace';
  if (joined.includes('thriller') || joined.includes('polic') || joined.includes('myst')) return 'thriller';
  if (joined.includes('jeun') || joined.includes('musiq') || joined.includes('coméd') || joined.includes('famill')) {
    return 'youth';
  }
  if (joined.includes('romanc') && joined.includes('tranche')) return 'jeju';
  if (joined.includes('romanc') || joined.includes('drame')) return 'melodrama';
  if (joined.includes('action') || joined.includes('horreur')) return 'noir';
  return POSTER_THEMES[seedIndex % POSTER_THEMES.length] || 'slate';
}

async function fetchJson<T>(url: string, timeoutMs = 12000, attempt = 0): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'DramaListeApp/1.0' },
    });
    if ((resp.status === 429 || resp.status >= 500) && attempt < 4) {
      clearTimeout(timer);
      const retryAfterSec = Number(resp.headers.get('retry-after'));
      const baseDelay =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(retryAfterSec * 1000, 4000)
          : 600 * (attempt + 1) + Math.floor(Math.random() * 250);
      await new Promise((r) => setTimeout(r, baseDelay));
      return fetchJson<T>(url, timeoutMs, attempt + 1);
    }
    if (!resp.ok) {
      throw new Error(`TVMaze HTTP ${resp.status}`);
    }
    return (await resp.json()) as T;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    const isNonRetryable4xx = /TVMaze HTTP 4(?!29)\d\d/.test(msg);
    if (!isNonRetryable4xx && attempt < 2) {
      clearTimeout(timer);
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      return fetchJson<T>(url, timeoutMs, attempt + 1);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      try {
        const value = await worker(items[idx], idx);
        results[idx] = { status: 'fulfilled', value };
      } catch (reason) {
        results[idx] = { status: 'rejected', reason };
      }
    }
  }

  const runners = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(runners);
  return results;
}

function getSeoulTodayStr(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
}

function mapShowToDrama(
  show: TvMazeShow,
  fetchedAt: string,
  allowedMonths: Set<string>,
  seedIndex = 0,
): MappedDrama | null {
  const title = (show.name || '').trim().slice(0, 160);
  if (!title) return null;

  const todayStr = getSeoulTodayStr();
  const rawEpisodes = Array.isArray(show._embedded?.episodes) ? show._embedded!.episodes : [];

  // Normalize sequential episode numbering across seasons if needed (up to 150 episodes)
  const episodeAirdates = rawEpisodes
    .map((ep, idx) => ({
      number: idx + 1,
      airdate: (ep.airdate || '').slice(0, 10),
      title: ep.name && ep.name !== `Episode ${ep.number}` ? ep.name.slice(0, 80) : undefined,
    }))
    .slice(0, 150);

  const totalEpisodes = Math.max(1, Math.min(300, rawEpisodes.length || 16));
  const releasedEpisodes = rawEpisodes.filter((ep) => Boolean(ep.airdate) && ep.airdate! <= todayStr).length;
  const clampedReleased = Math.max(0, Math.min(totalEpisodes, releasedEpisodes));

  // Find next unreleased episode date (strictly after Seoul today)
  const nextEpDate =
    rawEpisodes.find((ep) => Boolean(ep.airdate) && ep.airdate! > todayStr)?.airdate ||
    (show._embedded?.nextepisode?.airdate && show._embedded.nextepisode.airdate > todayStr
      ? show._embedded.nextepisode.airdate
      : '');

  // Accurate airStatus: if all episodes are already released and no future episode is scheduled, it's ENDED
  let airStatus: 'ongoing' | 'upcoming' | 'ended';
  const rawStatus = (show.status || '').toLowerCase();
  if (rawEpisodes.length > 0 && clampedReleased >= totalEpisodes && !nextEpDate) {
    airStatus = 'ended';
  } else if (clampedReleased === 0 && (nextEpDate || rawStatus === 'in development' || rawStatus === 'to be determined')) {
    airStatus = 'upcoming';
  } else if (nextEpDate || (clampedReleased > 0 && clampedReleased < totalEpisodes)) {
    airStatus = 'ongoing';
  } else {
    airStatus = 'ended';
  }

  // Determine the active season (the latest season that has episodes inside our 3-month window,
  // or the latest season overall for search results outside the window)
  const seasonStartMap = new Map<number, string>();
  const seasonsInWindow = new Set<number>();
  for (const ep of rawEpisodes) {
    if (!ep.airdate) continue;
    const seasonNum = ep.season || 1;
    const dateStr = ep.airdate.slice(0, 10);
    const prevStart = seasonStartMap.get(seasonNum);
    if (!prevStart || dateStr < prevStart) {
      seasonStartMap.set(seasonNum, dateStr);
    }
    if (allowedMonths.has(dateStr.slice(0, 7))) {
      seasonsInWindow.add(seasonNum);
    }
  }

  let activeSeason = 1;
  if (seasonsInWindow.size > 0) {
    activeSeason = Math.max(...Array.from(seasonsInWindow));
  } else if (seasonStartMap.size > 0) {
    activeSeason = Math.max(...Array.from(seasonStartMap.keys()));
  }

  const premiereDate =
    seasonStartMap.get(activeSeason) ||
    (show.premiered ? show.premiered.slice(0, 10) : '');
  const premiereMonth = premiereDate ? premiereDate.slice(0, 7) : '';

  // STRICT DISJOINT ASSIGNMENT: each drama belongs ONLY to the month its active season STARTED in!
  const activeMonths = allowedMonths.has(premiereMonth) ? [premiereMonth] : [];

  const seasonEpisodeDates = rawEpisodes
    .filter((ep) => (ep.season || 1) === activeSeason && Boolean(ep.airdate))
    .map((ep) => ep.airdate!.slice(0, 10))
    .sort();

  const monthEvents =
    activeMonths.length > 0 && seasonEpisodeDates.length > 0
      ? [
          {
            month: premiereMonth,
            episodesCount: seasonEpisodeDates.length,
            firstAirdate: seasonEpisodeDates[0],
            lastAirdate: seasonEpisodeDates[seasonEpisodeDates.length - 1],
          },
        ]
      : [];

  const genres = translateGenres(show.genres);
  const castDetails = extractCastDetails(show._embedded?.cast);
  const cast = castDetails.map((member) => member.name).slice(0, 8);

  const runtime = show.averageRuntime || show.runtime || 65;
  const yearFromPremiered = show.premiered ? Number(show.premiered.slice(0, 4)) : new Date().getFullYear();
  const year =
    Number.isFinite(yearFromPremiered) && yearFromPremiered >= 1990
      ? yearFromPremiered
      : new Date().getFullYear();

  const networkName = show.network?.name || show.webChannel?.name || 'Corée';
  const platformName = show.webChannel?.name || show.network?.name || 'Streaming';
  const rawSummary = stripHtml(show.summary).slice(0, 850);
  const dramaId = slugifyId(title);

  // Check cached French translation first
  const cachedFr = translationCache.get(dramaId);
  const fallbackFr = `Série sud-coréenne (${genres.slice(0, 2).join(', ')}) diffusée sur ${platformName}.`;

  const ratingAvg = show.rating?.average;
  const communityRating =
    typeof ratingAvg === 'number' && Number.isFinite(ratingAvg)
      ? `${ratingAvg.toFixed(1)}/10`
      : '';

  const imageUrl = show.image?.original || show.image?.medium || undefined;
  const sourceUrl = (show.officialSite || show.url || `https://www.tvmaze.com/shows/${show.id}`).slice(0, 500);
  const sourceTitle = show.officialSite ? networkName : 'TVMaze';

  const rawAkas = Array.isArray(show._embedded?.akas) ? show._embedded!.akas : [];
  const hangulAka = rawAkas.find((a) => typeof a.name === 'string' && /[\uAC00-\uD7AF]/.test(a.name));
  const alternateTitles = Array.from(
    new Set(
      rawAkas
        .filter((a) => {
          const code = a.country?.code?.toUpperCase();
          return !code || code === 'KR' || code === 'FR' || code === 'US' || code === 'GB';
        })
        .map((a) => (a.name || '').trim())
        .filter((name) => name.length > 0 && name.toLowerCase() !== title.toLowerCase()),
    ),
  ).slice(0, 8);

  const originalTitle = hangulAka?.name
    ? hangulAka.name.trim().slice(0, 160)
    : `${networkName} · ${year}`.slice(0, 160);

  return {
    dramaId,
    showId: show.id,
    title,
    originalTitle,
    alternateTitles,
    year,
    airStatus,
    totalEpisodes,
    releasedEpisodes: clampedReleased,
    episodeDuration: `${Math.round(runtime)} min`,
    airDay: formatAirDays(show.schedule?.days, airStatus),
    nextEpisodeDate: nextEpDate.slice(0, 40),
    platform: platformName.slice(0, 60),
    network: networkName.slice(0, 60),
    genres,
    cast,
    castDetails,
    synopsis: cachedFr || rawSummary || fallbackFr,
    summaryEn: rawSummary,
    synopsisLang: cachedFr || !rawSummary ? 'fr' : 'en',
    communityRating,
    sourceUrl,
    sourceTitle: sourceTitle.slice(0, 120),
    posterTheme: inferPosterTheme(genres, seedIndex),
    imageUrl,
    fetchedAt,
    episodeAirdates,
    premiereDate,
    premiereMonth,
    activeMonths,
    monthEvents,
  };
}

// 2nd Free AI: Gemini 3.5 Flash-Lite strictly for batched French synopsis translation (zero google_search quota!)
async function translateSynopsesBatch(
  entries: Array<{ id: string; text: string }>,
): Promise<{ translations: Record<string, string>; warning?: string }> {
  const translations: Record<string, string> = {};
  const toTranslate: Array<{ id: string; text: string }> = [];

  for (const item of entries) {
    const cleanText = (item.text || '').trim().slice(0, 700);
    if (!cleanText) continue;
    const cached = translationCache.get(item.id);
    if (cached) {
      translations[item.id] = cached;
    } else {
      toTranslate.push({ id: item.id, text: cleanText });
    }
  }

  if (toTranslate.length === 0) {
    return { translations };
  }

  if (!geminiAi) {
    return {
      translations,
      warning: "Clé API Gemini absente : les synopsis restent temporairement en anglais.",
    };
  }

  // Batch up to 16 items per single lightweight call to minimize free-tier requests
  let warning: string | undefined;
  const chunkSize = 16;
  for (let i = 0; i < toTranslate.length; i += chunkSize) {
    const chunk = toTranslate.slice(i, i + chunkSize);
    const prompt = `Traduis ces synopsis de séries coréennes (K-Dramas) en français naturel, fluide et fidèle (sans ajouter de spoilers ni de commentaires).
Réponds UNIQUEMENT avec un objet JSON strict où chaque clé est l'identifiant exact fourni et chaque valeur est la traduction française correspondante.

Entrée :
${JSON.stringify(chunk)}`;

    try {
      const interaction = await geminiAi.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        system_instruction:
          'Tu es un traducteur audiovisuel professionnel anglais vers français. Tu réponds exclusivement avec un objet JSON valide { "id": "traduction" }.',
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
        },
        store: false,
      });

      const raw = (interaction.output_text || '').trim();
      if (!raw) continue;
      const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned) as Record<string, unknown>;
      for (const item of chunk) {
        const translated = parsed[item.id];
        if (typeof translated === 'string' && translated.trim().length > 0) {
          const val = translated.trim().slice(0, 900);
          translationCache.set(item.id, val);
          translations[item.id] = val;
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[DramaListe Gemini Translation Error]', msg);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        warning =
          'Traduction française temporairement limitée par le quota gratuit Gemini — les fiches restent affichées en anglais.';
        break;
      }
      warning = 'Impossible de traduire certains synopsis pour le moment.';
    }
  }

  return { translations, warning };
}

async function applyFrenchTranslations(dramas: MappedDrama[]): Promise<string | undefined> {
  const missing = dramas
    .filter((d) => d.synopsisLang === 'en' && d.summaryEn.length > 0)
    .map((d) => ({ id: d.dramaId, text: d.summaryEn }));

  if (missing.length === 0) return undefined;
  const { translations, warning } = await translateSynopsesBatch(missing);
  for (const drama of dramas) {
    if (translations[drama.dramaId]) {
      drama.synopsis = translations[drama.dramaId];
      drama.synopsisLang = 'fr';
    }
  }
  return warning;
}

async function createServer() {
  const app = express();
  app.use((_req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      provider: 'tvmaze-free',
      translator: geminiAi ? 'gemini-3.5-flash-lite' : 'unavailable',
    });
  });

  // Route 1: DAILY packed 3-month K-Drama sync (Past month, Current month, Future month)
  app.post('/api/kdrama/sync', async (req, res) => {
    const force = Boolean(req.body?.force);
    const todayKey = new Date().toISOString().slice(0, 10);

    // Return fresh daily server cache if available (6h TTL within same calendar day)
    if (
      !force &&
      dailyCatalogCache &&
      dailyCatalogCache.dayKey === todayKey &&
      Date.now() - dailyCatalogCache.cachedAt < 6 * 60 * 60 * 1000
    ) {
      res.json(dailyCatalogCache.payload);
      return;
    }

    try {
      const fetchedAt = new Date().toISOString();
      const nextSyncDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const { months, keys: allowedMonths } = getThreeMonthWindow();
      const allDates = buildAllDatesForThreeMonths(months);

      // Source 1: Global TVMaze full schedule feed (fast ~500ms, catches newly listed/upcoming Korean dramas)
      // Source 2: Every single day in the 3-month window across KR TV, global web, and KR web streaming
      // Gentler concurrency (4 dates -> max ~12 requests in flight) avoids silent TVMaze 429 drops
      const [fullFeedResult, scheduleTasks] = await Promise.all([
        fetchJson<TvMazeScheduleEntry[]>(`${TVMAZE_BASE}/schedule/full`, 15000).catch(() => []),
        runWithConcurrency(allDates, 4, async (dateStr) => {
          const [tvList, webGlobalList, webKrList] = await Promise.all([
            fetchJson<TvMazeScheduleEntry[]>(`${TVMAZE_BASE}/schedule?country=KR&date=${dateStr}`).catch(() => []),
            fetchJson<TvMazeScheduleEntry[]>(`${TVMAZE_BASE}/schedule/web?date=${dateStr}`).catch(() => []),
            fetchJson<TvMazeScheduleEntry[]>(`${TVMAZE_BASE}/schedule/web?country=KR&date=${dateStr}`).catch(() => []),
          ]);
          return [
            ...(Array.isArray(tvList) ? tvList : []),
            ...(Array.isArray(webGlobalList) ? webGlobalList : []),
            ...(Array.isArray(webKrList) ? webKrList : []),
          ];
        }),
      ]);

      const candidateMap = new Map<number, TvMazeShow>();
      if (Array.isArray(fullFeedResult)) {
        for (const entry of fullFeedResult) {
          if (!entry.airdate || !allowedMonths.has(entry.airdate.slice(0, 7))) continue;
          const show = entry._embedded?.show || entry.show;
          if (isKoreanShow(show) && isScriptedDrama(show) && !candidateMap.has(show.id)) {
            candidateMap.set(show.id, show);
          }
        }
      }

      for (const result of scheduleTasks) {
        if (result.status !== 'fulfilled') continue;
        for (const entry of result.value) {
          const show = entry._embedded?.show || entry.show;
          if (isKoreanShow(show) && isScriptedDrama(show) && !candidateMap.has(show.id)) {
            candidateMap.set(show.id, show);
          }
        }
      }

      // Enrich all discovered Korean dramas across the 3-month window (gentler concurrency = fewer dropped titles)
      const idsToFetch = Array.from(candidateMap.keys()).slice(0, 120);
      const enrichedResults = await runWithConcurrency(idsToFetch, 4, async (id, idx) => {
        const detail = await fetchJson<TvMazeShow>(
          `${TVMAZE_BASE}/shows/${id}?embed[]=episodes&embed[]=cast&embed[]=nextepisode&embed[]=akas`,
        );
        const mapped = mapShowToDrama(detail, fetchedAt, allowedMonths, idx);
        return mapped ? { drama: mapped, imdbExternalId: detail.externals?.imdb ?? null } : null;
      });

      const seenDramaIds = new Set<string>();
      const dramaEntries: Array<{ drama: MappedDrama; imdbExternalId: string | null }> = [];
      for (const resItem of enrichedResults) {
        if (resItem.status !== 'fulfilled' || !resItem.value) continue;
        const { drama: d, imdbExternalId } = resItem.value;
        if (seenDramaIds.has(d.dramaId)) continue;
        // Strict disjoint 3-month filter: keep only dramas whose active season STARTED in Past/Current/Future month
        if (!d.premiereMonth || !allowedMonths.has(d.premiereMonth)) continue;
        seenDramaIds.add(d.dramaId);
        dramaEntries.push({ drama: d, imdbExternalId });
      }

      // Enrich real public IMDb ratings from official public dataset (zero API key / zero quota)
      await applyImdbRatings(dramaEntries);

      const dramas = dramaEntries.map((e) => e.drama);

      // Preserve previously confirmed dramas inside the active 3-month window if a transient TVMaze request missed them
      if (dailyCatalogCache?.payload?.dramas?.length) {
        for (const prevDrama of dailyCatalogCache.payload.dramas) {
          if (
            prevDrama.premiereMonth &&
            allowedMonths.has(prevDrama.premiereMonth) &&
            !seenDramaIds.has(prevDrama.dramaId)
          ) {
            seenDramaIds.add(prevDrama.dramaId);
            dramas.push(prevDrama);
          }
        }
      }

      // Sort: Ongoing first, then Upcoming, then recently Ended within the 3 months
      dramas.sort((a, b) => {
        const rank = (s: MappedDrama['airStatus']) => (s === 'ongoing' ? 0 : s === 'upcoming' ? 1 : 2);
        const diff = rank(a.airStatus) - rank(b.airStatus);
        if (diff !== 0) return diff;
        if (a.nextEpisodeDate && b.nextEpisodeDate) return a.nextEpisodeDate.localeCompare(b.nextEpisodeDate);
        return a.title.localeCompare(b.title);
      });

      if (dramas.length === 0) {
        res.status(502).json({
          error: 'Impossible de récupérer le programme des 3 mois pour le moment. Réessayez dans un instant.',
        });
        return;
      }

      // Translate English synopses to French via 2nd free Gemini AI (gemini-3.5-flash-lite, batched + cached)
      const translationWarning = await applyFrenchTranslations(dramas);

      const payload = {
        dramas,
        months,
        sources: [
          {
            url: 'https://www.tvmaze.com/schedule?country=KR',
            title: 'TVMaze — Grille TV & Web Corée (3 mois)',
          },
        ],
        syncedAt: fetchedAt,
        nextSyncAt: nextSyncDate,
        translationWarning,
        provider: 'tvmaze+gemini-flash-lite',
      };

      dailyCatalogCache = {
        dayKey: todayKey,
        cachedAt: Date.now(),
        payload,
      };

      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors de la synchronisation quotidienne.';
      console.error('[DramaListe 3-Month Sync Error]', msg);
      res.status(502).json({ error: msg });
    }
  });

  // Route 2: On-demand free K-Drama search + French synopsis translation via Gemini Flash-Lite
  app.post('/api/kdrama/search', async (req, res) => {
    const queryText = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 120) : '';
    if (queryText.length < 2) {
      res.status(400).json({ error: 'Entrez au moins 2 caractères pour lancer la recherche.' });
      return;
    }

    try {
      const fetchedAt = new Date().toISOString();
      const { keys: allowedMonths } = getThreeMonthWindow();
      const rawResults = await fetchJson<TvMazeSearchEntry[]>(
        `${TVMAZE_BASE}/search/shows?q=${encodeURIComponent(queryText)}`,
      );

      const koreanMatches = rawResults.filter(
        (entry) => isKoreanShow(entry.show) && isScriptedDrama(entry.show),
      );
      const selected = (koreanMatches.length > 0 ? koreanMatches : rawResults.slice(0, 6)).slice(0, 8);

      const enriched = await runWithConcurrency(selected, 5, async (entry, idx) => {
        const detail = await fetchJson<TvMazeShow>(
          `${TVMAZE_BASE}/shows/${entry.show.id}?embed[]=episodes&embed[]=cast&embed[]=nextepisode&embed[]=akas`,
        );
        const mapped = mapShowToDrama(detail, fetchedAt, allowedMonths, idx);
        return mapped ? { drama: mapped, imdbExternalId: detail.externals?.imdb ?? null } : null;
      });

      const seenIds = new Set<string>();
      const entries: Array<{ drama: MappedDrama; imdbExternalId: string | null }> = [];
      for (const r of enriched) {
        if (r.status === 'fulfilled' && r.value && !seenIds.has(r.value.drama.dramaId)) {
          seenIds.add(r.value.drama.dramaId);
          entries.push(r.value);
        }
      }

      await applyImdbRatings(entries);
      const dramas = entries.map((e) => e.drama);

      const translationWarning = await applyFrenchTranslations(dramas);

      res.json({
        dramas,
        sources: [{ url: 'https://www.tvmaze.com', title: 'TVMaze (API publique gratuite)' }],
        query: queryText,
        translationWarning,
        provider: 'tvmaze+gemini-flash-lite',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors de la recherche gratuite.';
      console.error('[DramaListe Search Error]', msg);
      res.status(502).json({ error: msg });
    }
  });

  // Route 3: Dedicated lightweight French synopsis translation endpoint (2nd free Gemini AI)
  app.post('/api/kdrama/translate', async (req, res) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const items = rawItems
      .filter(
        (x: unknown): x is { id: string; text: string } =>
          Boolean(x) &&
          typeof x === 'object' &&
          typeof (x as { id?: unknown }).id === 'string' &&
          typeof (x as { text?: unknown }).text === 'string',
      )
      .slice(0, 20);

    if (items.length === 0) {
      res.status(400).json({ error: 'Aucun texte à traduire.' });
      return;
    }

    const { translations, warning } = await translateSynopsesBatch(items);
    res.json({ translations, warning });
  });

  // Route 4: Lightweight cached cast lookup (portraits, real names, character names) for already-cached dramas
  app.get('/api/kdrama/cast', async (req, res) => {
    const rawShowId = typeof req.query.showId === 'string' ? req.query.showId.trim() : '';
    const parsedShowId = /^\d+$/.test(rawShowId) ? Number(rawShowId) : 0;
    const validShowId = Number.isInteger(parsedShowId) && parsedShowId > 0 ? parsedShowId : 0;
    const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 120) : '';

    if (!validShowId && rawTitle.length < 2) {
      res.status(400).json({ error: 'Paramètre showId ou title requis.', castDetails: [] });
      return;
    }

    const cacheKey = validShowId ? `id:${validShowId}` : `title:${rawTitle.toLowerCase()}`;
    const cached = castCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < CAST_CACHE_TTL_MS) {
      res.json({ castDetails: cached.items });
      return;
    }

    try {
      let targetId = validShowId;
      let castEntries: TvMazeCastEntry[] = [];

      if (targetId > 0) {
        const result = await fetchJson<TvMazeCastEntry[]>(`${TVMAZE_BASE}/shows/${targetId}/cast`);
        if (Array.isArray(result)) {
          castEntries = result;
        }
      }

      if (castEntries.length === 0 && rawTitle.length >= 2) {
        const searchResults = await fetchJson<TvMazeSearchEntry[]>(
          `${TVMAZE_BASE}/search/shows?q=${encodeURIComponent(rawTitle)}`,
        );
        if (Array.isArray(searchResults) && searchResults.length > 0) {
          const normalizedQuery = rawTitle.toLowerCase();
          const koreanMatches = searchResults.filter(
            (entry) => isKoreanShow(entry.show) && isScriptedDrama(entry.show),
          );
          const pool = koreanMatches.length > 0 ? koreanMatches : searchResults;
          const exactMatch = pool.find(
            (entry) => (entry.show.name || '').trim().toLowerCase() === normalizedQuery,
          );
          const best = exactMatch || pool[0];
          if (best?.show?.id && best.show.id !== targetId) {
            targetId = best.show.id;
            const fetched = await fetchJson<TvMazeCastEntry[]>(`${TVMAZE_BASE}/shows/${targetId}/cast`);
            if (Array.isArray(fetched)) {
              castEntries = fetched;
            }
          }
        }
      }

      const castDetails = extractCastDetails(castEntries);
      setCastCacheEntry(cacheKey, castDetails);
      if (targetId > 0) {
        setCastCacheEntry(`id:${targetId}`, castDetails);
      }

      res.json({ castDetails, ...(targetId > 0 ? { showId: targetId } : {}) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[DramaListe Cast Error]', msg);
      res.status(502).json({ error: 'Impossible de charger la distribution.', castDetails: [] });
    }
  });

  if (!isProduction) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ...(disableHmr ? { ws: false } : {}),
      },
      appType: 'spa',
    });

    if (disableHmr) {
      // Vite 8 still calls wsTransport.connect() in @vite/client even when server.ws is false,
      // causing "WebSocket closed without opened." against unreachable port 24678 behind the proxy.
      const noopWs =
        'createConnection: () => ({ readyState: 1, addEventListener() {}, removeEventListener() {}, send() {}, close() {} }),';
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result) return next();
          const patched = result.code
            .replaceAll('await wsTransport.connect(handlers);', 'return;')
            .replaceAll('await wsTransport.disconnect();', 'return;')
            .replaceAll('wsTransport.send(data);', 'return;')
            .replaceAll(
              'createConnection: () => new WebSocket(`${socketProtocol}://${socketHost}?token=${wsToken}`, "vite-hmr"),',
              noopWs,
            )
            .replaceAll(
              'createConnection: () => new WebSocket(`${socketProtocol}://${directSocketHost}?token=${wsToken}`, "vite-hmr"),',
              noopWs,
            );
          res
            .set({
              'Cache-Control': 'no-store, no-cache, must-revalidate',
              Pragma: 'no-cache',
              Expires: '0',
            })
            .type('application/javascript')
            .send(patched);
        } catch (err) {
          next(err);
        }
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DramaListe server running on http://localhost:${PORT} (TVMaze 3-month + Gemini Flash-Lite translator)`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
