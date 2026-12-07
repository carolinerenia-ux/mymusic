// Accès à YouTube : recherche et tendances (API officielle, clé nécessaire),
// et ajout d'un titre par son lien (sans clé).

import { isVideoId } from './library.js';
import { Keys } from './key-store.js';

const API = 'https://www.googleapis.com/youtube/v3/';
const CACHE_STORAGE = 'mm_yt_cache';
const COUNT_STORAGE = 'mm_yt_count';
const DAY = 24 * 60 * 60 * 1000;
const CACHE_TIME = DAY;
const CACHE_MAX = 80; // assez pour tous les genres et les autres recherches
const TIMEOUT = 8000;

export const getKey = () => Keys.get();
export const setKey = (key) => Keys.set(key);

function readJSON(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    return {};
  }
}

// Le quota repart à zéro à minuit, heure du Pacifique.
const quotaDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });

export function searchesToday() {
  const count = readJSON(COUNT_STORAGE);
  return count.day === quotaDay() ? count.n : 0;
}

function countSearch() {
  localStorage.setItem(COUNT_STORAGE, JSON.stringify({ day: quotaDay(), n: searchesToday() + 1 }));
}

const inFlight = new Map();

// Garde les résultats 24 h et évite les demandes en double.
function cached(key, load) {
  const hit = readJSON(CACHE_STORAGE)[key];
  if (hit && Date.now() - hit.at < CACHE_TIME) return Promise.resolve(hit.tracks);
  if (inFlight.has(key)) return inFlight.get(key);

  const request = load().then((tracks) => {
    const entries = Object.entries({ ...readJSON(CACHE_STORAGE), [key]: { at: Date.now(), tracks } })
      .filter(([, v]) => Date.now() - v.at < CACHE_TIME)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, CACHE_MAX);
    // Stockage plein : on garde moins de résultats, plutôt qu'aucun.
    for (let size = entries.length; size > 0; size = Math.floor(size / 2)) {
      try {
        localStorage.setItem(CACHE_STORAGE, JSON.stringify(Object.fromEntries(entries.slice(0, size))));
        break;
      } catch { /* nouvel essai avec deux fois moins */ }
    }
    return tracks;
  }).finally(() => inFlight.delete(key));

  inFlight.set(key, request);
  return request;
}

async function getJSON(url) {
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
  } catch {
    throw new Error('YouTube ne répond pas. Vérifie ta connexion.');
  }
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

async function call(path, params) {
  const key = getKey();
  if (!key) throw new Error('Ajoute ta clé YouTube pour lancer une recherche.');
  const { res, data } = await getJSON(`${API}${path}?${new URLSearchParams({ ...params, key })}`);
  if (res.ok) return data;

  const error = data.error || {};
  const reasons = JSON.stringify([error.errors, error.details, error.status]);
  if (/quota|rateLimit|RESOURCE_EXHAUSTED/i.test(reasons) || res.status === 429) {
    throw new Error('Limite YouTube atteinte. Réessaie plus tard ou colle un lien YouTube.');
  }
  if (/API_KEY_INVALID|keyInvalid/i.test(reasons)) throw new Error('Clé YouTube non valide.');
  if (/REFERRER|referer/i.test(reasons)) throw new Error("Cette clé n'autorise pas l'adresse de MyMusic.");
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(reasons)) {
    throw new Error("YouTube Data API v3 n'est pas activée pour cette clé.");
  }
  throw new Error(`YouTube a refusé la demande (erreur ${res.status}).`);
}

function parseDuration(iso = '') {
  const m = iso.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return 0;
  const [, d = 0, h = 0, min = 0, s = 0] = m;
  return d * 86400 + h * 3600 + min * 60 + Number(s);
}

// Versions audio publiées automatiquement (« Artiste - Topic ») : YouTube bloque
// souvent leur lecture sur les autres sites, contrairement aux clips officiels.
const isTopic = (channel) => / - Topic$/.test(channel || '');

function toTrack(item) {
  const thumbs = item.snippet.thumbnails || {};
  return {
    id: item.id,
    title: item.snippet.title,
    artist: item.snippet.channelTitle.replace(/ - Topic$/, ''),
    topic: isTopic(item.snippet.channelTitle),
    channelId: item.snippet.channelId || '',
    views: Number(item.statistics?.viewCount) || 0,
    embeddable: item.status ? item.status.embeddable !== false && item.status.privacyStatus === 'public' : true,
    cover: (thumbs.maxres || thumbs.medium || thumbs.high || thumbs.default || {}).url || '',
    duration: parseDuration(item.contentDetails?.duration),
    fetchedAt: Date.now()
  };
}

export async function fetchTracks(ids) {
  const tracks = [];
  for (let i = 0; i < ids.length; i += 50) {
    const data = await call('videos', {
      part: 'snippet,contentDetails,status,statistics', // même coût : 1 unité pour 50 titres
      id: ids.slice(i, i + 50).join(',')
    });
    tracks.push(...data.items.map(toTrack));
  }
  return tracks;
}

// Une page de 50 résultats : { tracks, next } (next = page suivante, ou '').
// music = false : sans le filtre de catégorie « Musique », car beaucoup de clips
// sont classés ailleurs (recherches tapées). Mon Flow et les genres le gardent.
// recent = true : nouveautés, les plus vues parmi celles sorties depuis 30 jours.
// audio = true : garde les versions audio « Artiste - Topic » (souvent bloquées hors
// de youtube.com, mais parfois la seule version du morceau). Recherches tapées seulement.
export function searchPage(query, { music = true, pageToken = '', recent = false, audio = false } = {}) {
  const q = query.trim().toLowerCase();
  const since = recent ? new Date(Date.now() - 30 * DAY).toISOString().slice(0, 10) : '';
  return cached(`s8:${music ? 'm' : 'a'}:${since}:${pageToken}:${q}`, async () => {
    const data = await call('search', {
      part: 'snippet',
      type: 'video',
      ...(music && { videoCategoryId: '10' }), // Musique
      videoEmbeddable: 'true', // lisible dans MyMusic
      videoSyndicated: 'true',
      regionCode: 'FR',
      maxResults: '50', // le maximum, pour la même recherche comptée
      ...(pageToken && { pageToken }),
      ...(recent && { order: 'viewCount', publishedAfter: `${since}T00:00:00Z` }),
      q: query
    });
    countSearch();
    const next = data.nextPageToken || '';
    const ids = data.items.map((item) => item.id.videoId).filter(isVideoId);
    if (!ids.length) return { tracks: [], next };
    const byId = new Map((await fetchTracks(ids)).map((t) => [t.id, t]));
    return { tracks: ids.map((id) => byId.get(id)).filter(Boolean), next };
  }).then((page) => (audio ? page : { ...page, tracks: page.tracks.filter((t) => !t.topic) }));
}

export const searchMusic = (query) => searchPage(query).then((page) => page.tracks);

// Toutes les vidéos publiées par une chaîne (sa playlist « uploads »), les plus récentes
// d'abord. N'utilise pas le quota de recherche : 2 unités par tranche de 50 titres.
const CHANNEL_MAX = 300;
export function channelTracks(channelId) {
  if (!/^UC[\w-]{22}$/.test(channelId)) return Promise.resolve([]);
  return cached(`u1:${channelId}`, async () => {
    const ids = [];
    let pageToken = '';
    do {
      const data = await call('playlistItems', {
        part: 'contentDetails',
        playlistId: `UU${channelId.slice(2)}`,
        maxResults: '50',
        ...(pageToken && { pageToken })
      });
      ids.push(...(data.items || []).map((item) => item.contentDetails?.videoId).filter(isVideoId));
      pageToken = data.nextPageToken || '';
    } while (pageToken && ids.length < CHANNEL_MAX);
    if (!ids.length) return [];
    return (await fetchTracks(ids)).filter((t) => t.embeddable && !t.topic);
  });
}

// Clips musicaux les plus populaires du moment dans un pays.
// N'utilise pas le quota de recherche (1 unité).
export function trendingMusic(region = 'FR') {
  return cached(`t1:${region}`, async () => {
    const data = await call('videos', {
      part: 'snippet,contentDetails,status,statistics',
      chart: 'mostPopular',
      videoCategoryId: '10',
      regionCode: region,
      maxResults: '50'
    });
    return data.items.filter((item) => item.status?.embeddable !== false)
      .map(toTrack).filter((t) => !t.topic);
  });
}

export function parseVideoLink(text) {
  let url;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com') {
    id = url.pathname === '/watch'
      ? url.searchParams.get('v')
      : (url.pathname.match(/^\/(?:shorts|live)\/([^/]+)/) || [])[1];
  }
  return isVideoId(id) ? id : null;
}

// Infos d'un titre à partir de son lien, sans clé ni quota.
export async function trackFromLink(id) {
  const link = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
  const { res, data } = await getJSON(`https://www.youtube.com/oembed?format=json&url=${link}`);
  if (!res.ok) throw new Error('Cette vidéo est introuvable ou privée.');
  return {
    id,
    title: data.title,
    artist: String(data.author_name || '').replace(/ - Topic$/, ''),
    topic: isTopic(data.author_name),
    // Même image en format large, sans bandes noires en haut et en bas.
    cover: String(data.thumbnail_url || '').replace('/hqdefault.', '/mqdefault.'),
    duration: 0,
    fetchedAt: Date.now()
  };
}
