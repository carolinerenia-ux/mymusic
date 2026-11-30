// Mon Flow : 30 % de coups de cœur et 70 % de découvertes.
// Coups de cœur -> artistes similaires (Wikidata + ListenBrainz, gratuits et
// sans clé) -> titres YouTube. Ils reçoivent seulement le nom ou l'identifiant de l'artiste.
// Les découvertes sont gardées en réserve pour économiser les recherches YouTube.

import { Store } from './store.js';
import { shuffled } from './player.js';
import * as YT from './youtube-api.js';

export const FLOW_SIZE = 20;
export const FLOW_LIKED = 6;
const FLOW_NEW = FLOW_SIZE - FLOW_LIKED;

const SEEDS = 2;              // artistes préférés utilisés pour remplir la réserve
const SIMILAR_PER_SEED = 2;   // donc 4 recherches YouTube au maximum
const DAILY_SEARCHES = 40;    // par appareil, pour en laisser pour le reste
const SEEN_MAX = 2000;
const DAY = 24 * 60 * 60 * 1000;
const POOL_TIME = 7 * DAY;
const SIMILAR_TIME = 30 * DAY;
const SIMILAR_KEY = 'mm_similar';
const ALGORITHM = 'session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30';

const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const ownerKey = () => `mm_flow_${Store.owner || 'local'}`;
const today = () => new Date().toDateString();

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch { /* stockage plein : la réserve sera recréée */ }
}

// seen = découvertes déjà proposées ; pool = réserve ; usage = recherches du jour.
function load(key = ownerKey()) {
  const saved = read(key, {});
  return {
    seen: Array.isArray(saved.seen) ? saved.seen : [],
    pool: Array.isArray(saved.pool) ? saved.pool : [],
    usage: saved.usage?.day === today() ? saved.usage : { day: today(), n: 0 }
  };
}

// "Artiste - Titre" si le titre contient l'artiste, sinon le nom de la chaîne.
export function mainArtist(track) {
  const parts = track.title.split(/\s[-–—]\s/);
  const name = parts.length > 1 ? parts[0] : track.artist;
  return name
    .replace(/\s*(vevo|official|officiel)$/i, '')
    .replace(/([a-zà-ÿ])([A-Z])/g, parts.length > 1 ? '$1$2' : '$1 $2')
    .split(/\s*(?:,|\s&\s|\sx\s|\s(?:feat|ft)\.?\s)\s*/i)[0]
    .trim();
}

function songName(track) {
  return norm(track.title.split(/\s[-–—]\s/).pop().replace(/[([].*?[)\]]/g, ''));
}

// Reconnaît aussi une autre version d'un titre connu (clip, audio, paroles...).
function isSameSong(a, b) {
  if (a.id === b.id) return true;
  const song = songName(a);
  const artist = norm(mainArtist(a));
  return song.length >= 3 && artist.length >= 2
    && norm(b.title).includes(song) && norm(b.artist + b.title).includes(artist);
}

function isDiscovery(track, seen) {
  return !Store.savedIds().includes(track.id) && !seen.includes(track.id)
    && !Store.savedTracks().some((known) => isSameSong(known, track));
}

function available(data) {
  const source = Store.state.likedIds.length ? 'similar' : 'trending';
  return data.pool.filter((t) => t.source === source
    && Date.now() - t.fetchedAt < POOL_TIME && isDiscovery(t, data.seen));
}

// Prend un titre de chaque artiste à tour de rôle, pour varier.
function pickVaried(tracks, count) {
  const groups = new Map();
  for (const t of tracks) groups.set(t.group, [...(groups.get(t.group) || []), t]);
  const picked = [];
  while (picked.length < count && groups.size) {
    for (const [name, list] of groups) {
      if (picked.length < count) picked.push(list.shift());
      if (!list.length) groups.delete(name);
    }
  }
  return picked;
}

// ---------------------------------------------------------------- Artistes similaires
async function getJSON(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Erreur ${res.status}`);
  return res.json();
}

const wikidata = (params) => getJSON(`https://www.wikidata.org/w/api.php?${
  new URLSearchParams({ ...params, format: 'json', origin: '*' })}`);

// Identifiant musical de l'artiste (propriété P434 de Wikidata).
// En cas d'homonymes, on garde celui qui a le plus de pages et de sites associés.
async function findArtistId(name) {
  const search = await wikidata({
    action: 'query',
    list: 'search',
    srsearch: `"${name.replace(/["\\]/g, ' ')}" haswbstatement:P434`,
    srlimit: '10'
  });
  const ids = (search.query?.search || []).map((result) => result.title);
  if (!ids.length) return null;
  const { entities = {} } = await wikidata({
    action: 'wbgetentities',
    ids: ids.join('|'),
    props: 'labels|claims|sitelinks',
    languages: 'fr|en|mul'
  });
  const links = (entity) => Object.keys(entity.sitelinks || {}).length;
  const [best] = Object.values(entities)
    .filter((e) => Object.values(e.labels || {}).some((label) => norm(label.value) === norm(name)))
    .sort((a, b) => links(b) - links(a));
  const id = best?.claims?.P434?.[0]?.mainsnak?.datavalue?.value;
  return /^[0-9a-f-]{36}$/.test(id) ? id : null;
}

async function similarArtists(name) {
  const key = norm(name);
  const cache = read(SIMILAR_KEY, {});
  if (cache[key] && Date.now() - cache[key].at < SIMILAR_TIME) return cache[key].names;
  try {
    const id = await findArtistId(name);
    if (!id) return [];
    const artists = await getJSON(
      `https://labs.api.listenbrainz.org/similar-artists/json?artist_mbids=${id}&algorithm=${ALGORITHM}`
    );
    const names = artists.map((a) => a?.name)
      .filter((n) => typeof n === 'string' && norm(n) && norm(n) !== key).slice(0, 25);
    const entries = Object.entries({ ...read(SIMILAR_KEY, {}), [key]: { at: Date.now(), names } })
      .sort((a, b) => b[1].at - a[1].at).slice(0, 100);
    write(SIMILAR_KEY, Object.fromEntries(entries));
    return names;
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- Réserve
async function chooseSearches(favorites) {
  const known = new Set(favorites.map(norm));
  const searches = new Set();
  const spare = [];
  for (const seed of favorites.slice(0, SEEDS)) {
    const similar = shuffled((await similarArtists(seed)).filter((n) => !known.has(norm(n))));
    // Pas d'artiste similaire : d'autres titres de l'artiste préféré.
    if (!similar.length) searches.add(seed);
    similar.slice(0, SIMILAR_PER_SEED).forEach((n) => searches.add(n));
    spare.push(...similar.slice(SIMILAR_PER_SEED));
  }
  // Si une partie manque, l'autre artiste préféré complète la sélection.
  for (const name of spare) {
    if (searches.size >= SEEDS * SIMILAR_PER_SEED) break;
    searches.add(name);
  }
  return [...searches];
}

async function fill(key) {
  const stillHere = () => ownerKey() === key;
  const found = [];
  let error = null;

  if (!Store.state.likedIds.length) {
    const tracks = await YT.trendingMusic();
    found.push(...tracks.map((t) => ({ ...t, source: 'trending', group: norm(t.artist) })));
  } else {
    const liked = shuffled(Store.getTracks(Store.state.likedIds).filter((t) => t.fetchedAt));
    // Un artiste présent plusieurs fois dans les favoris a plus de chances d'être choisi.
    const favorites = [...new Set(liked.map(mainArtist).filter(Boolean))];
    if (!favorites.length) throw new Error('Tes coups de cœur sont en cours d’actualisation.');
    const searches = await chooseSearches(favorites);

    for (const artist of searches) {
      if (!stillHere()) return;
      const data = load(key);
      if (data.usage.n >= DAILY_SEARCHES) {
        error = new Error('Limite de découvertes du jour atteinte sur cet appareil.');
        break;
      }
      const before = YT.searchesToday();
      try {
        const tracks = await YT.searchMusic(artist);
        found.push(...shuffled(tracks).map((t) => ({ ...t, source: 'similar', group: norm(artist) })));
      } catch (err) {
        error = err;
      }
      if (YT.searchesToday() > before) {
        data.usage.n += 1;
        write(key, data);
      }
      if (error) break;
    }
  }

  if (!stillHere()) return;
  const data = load(key);
  const pool = available(data);
  for (const track of found) {
    // Écarte les extraits très courts et les longues compilations.
    if (track.duration < 60 || track.duration > 600) continue;
    if (isDiscovery(track, data.seen) && !pool.some((t) => isSameSong(t, track))) pool.push(track);
  }
  write(key, { ...data, pool });
  if (error && !pool.length) throw error;
}

const filling = new Map();

export const Discover = {
  // Réserve suffisante pour un Flow complet.
  ready() {
    return available(load()).length >= this.needed();
  },

  // Avec moins de 6 coups de cœur, les découvertes complètent les 20 titres.
  needed() {
    return Math.max(FLOW_NEW, FLOW_SIZE - Store.state.likedIds.length);
  },

  preview(count) {
    return pickVaried(available(load()), count);
  },

  // Remplit la réserve si nécessaire. Une seule préparation à la fois par compte.
  prepare() {
    if (this.ready()) return Promise.resolve();
    const key = ownerKey();
    if (!filling.has(key)) {
      filling.set(key, fill(key).finally(() => filling.delete(key)));
    }
    return filling.get(key);
  },

  // Crée un Flow et note ses découvertes pour ne pas les proposer à nouveau.
  take() {
    const key = ownerKey();
    const data = load(key);
    const fresh = pickVaried(available(data), this.needed());
    if (!fresh.length) return [];
    // S'il manque des découvertes, on garde la proportion 30 / 70.
    const likedCount = Math.min(FLOW_LIKED, Math.round((fresh.length * FLOW_LIKED) / FLOW_NEW));
    const liked = shuffled(Store.state.likedIds).slice(0, likedCount);
    const ids = fresh.map((t) => t.id);
    const used = new Set(ids);
    write(key, {
      ...data,
      seen: [...ids, ...data.seen].slice(0, SEEN_MAX),
      pool: data.pool.filter((t) => !used.has(t.id))
    });
    Store.remember(fresh);
    return shuffled([...liked, ...ids]);
  }
};
