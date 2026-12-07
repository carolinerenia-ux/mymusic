// Mon Flow : 10 % de coups de cœur et 90 % de découvertes.
// Coups de cœur -> artistes similaires (Wikidata + ListenBrainz, gratuits et
// sans clé), ceux qui partagent un genre (Wikidata) en premier -> titres YouTube. Ils reçoivent seulement le nom ou l'identifiant de l'artiste.
// Les découvertes sont gardées en réserve pour économiser les recherches YouTube.

import { Store } from './store.js';
import { shuffled } from './player.js';
import { mainArtist, norm, songKey } from './titles.js';
import * as YT from './youtube-api.js';

export const FLOW_SIZE = 30;
export const FLOW_LIKED = 3;
const FLOW_NEW = FLOW_SIZE - FLOW_LIKED;

const SEEDS = 4;              // artistes préférés utilisés pour remplir la réserve
const SIMILAR_PER_SEED = 2;   // donc 8 recherches YouTube au maximum (50 résultats chacune)
const DAILY_SEARCHES = 32;    // par appareil, pour en laisser pour le reste
const MIN_ARTISTS = 4;        // en dessous, la réserve n'est plus assez variée
const REFILL_DELAY = 6 * 60 * 60 * 1000;
const POOL_MAX = 600;
const USED_MAX = 80;          // artistes utilisés récemment, à éviter
const DISLIKES_TO_BLOCK = 2;  // « Je n'aime pas » avant d'écarter un artiste
const SEEN_MAX = 2000;
const PER_ARTIST = 6;         // titres gardés par artiste dans la réserve, pour changer d'artistes plus souvent
const SONGS_MAX = 1000;       // morceaux déjà proposés, toutes versions confondues (clip, audio, paroles...)
const LIKED_USED_MAX = 300;
const LOVED_MAX = 100;        // artistes « J'aime » (pouce en haut), les plus récents gardés   // coups de cœur déjà repris dans le Flow, du plus récent au plus ancien
const DAY = 24 * 60 * 60 * 1000;
const POOL_TIME = 7 * DAY;
const SIMILAR_TIME = 30 * DAY;
const SIMILAR_KEY = 'mm_similar2'; // { artiste: { at, genres, artists: [{ name, genres }] } }
const ALGORITHM = 'session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30';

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

// Garde au plus PER_ARTIST titres par artiste (les premiers de la liste).
function capPerArtist(tracks) {
  const count = {};
  return tracks.filter((t) => (count[t.group] = (count[t.group] || 0) + 1) <= PER_ARTIST);
}

// Morceau reconnu dans toutes ses versions : "artiste|titre".
function songEntry(t) {
  const artist = norm(mainArtist(t));
  const song = songKey(t);
  return artist.length >= 2 && song.length >= 2 ? `${artist}|${song}` : null;
}

// seen = découvertes déjà proposées ; songs = leurs morceaux ; pool = réserve ;
// usage = recherches du jour ; used = artistes déjà utilisés ;
// likedUsed = coups de cœur déjà repris ; disliked = « Je n'aime pas » par artiste ;
// loved = artistes « J'aime » : { nom normalisé: { name, at } }.
function load(key = ownerKey()) {
  const saved = read(key, {});
  const list = (value) => (Array.isArray(value) ? value : []);
  return {
    seen: list(saved.seen),
    songs: list(saved.songs),
    likedUsed: list(saved.likedUsed),
    pool: capPerArtist(list(saved.pool)),
    used: list(saved.used),
    disliked: saved.disliked && typeof saved.disliked === 'object' ? saved.disliked : {},
    loved: saved.loved && typeof saved.loved === 'object' ? saved.loved : {},
    filledAt: Number(saved.filledAt) || 0,
    usage: saved.usage?.day === today() ? saved.usage : { day: today(), n: 0 }
  };
}

const lovedNames = (data) => Object.values(data.loved).map((l) => l.name).filter(Boolean);
// Le Flow s'appuie sur les coups de cœur et les artistes « J'aime » ; sans eux, sur les tendances.
const hasSeeds = (data) => Store.state.likedIds.length > 0 || lovedNames(data).length > 0;
const isBlocked = (data, artist) => (data.disliked[norm(artist)] || 0) >= DISLIKES_TO_BLOCK;

// Reconnaît un titre déjà présent dans une liste, même dans une autre version
// (clip, audio, paroles...). heard = morceaux "artiste|titre" déjà proposés.
// add() complète la liste.
function songMatcher(tracks, heard = []) {
  const ids = new Set();
  const songs = heard.map((key) => key.split('|')).map(([artist, song]) => ({ artist, song }));
  const add = (t) => {
    ids.add(t.id);
    const entry = { song: songKey(t), artist: norm(mainArtist(t)) };
    if (entry.song.length >= 2 && entry.artist.length >= 2) songs.push(entry);
  };
  tracks.forEach(add);
  const has = (t) => {
    if (ids.has(t.id)) return true;
    const song = songKey(t);
    const title = norm(t.title);
    const all = norm(t.artist + t.title);
    return songs.some((k) => all.includes(k.artist)
      && (k.song === song || (k.song.length >= 6 && title.includes(k.song))));
  };
  return { add, has };
}

// Découvertes encore valables, sans la bibliothèque ni ce qui a déjà été proposé ou refusé.
function available(data) {
  const source = hasSeeds(data) ? 'similar' : 'trending';
  const saved = new Set(Store.savedIds());
  const seen = new Set(data.seen);
  const known = songMatcher(Store.savedTracks(), data.songs);
  return data.pool.filter((t) => t.source === source
    && Date.now() - t.fetchedAt < POOL_TIME
    && !saved.has(t.id) && !seen.has(t.id)
    && !(data.disliked[t.group] >= DISLIKES_TO_BLOCK) && !isBlocked(data, mainArtist(t))
    && !known.has(t));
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

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const qid = (value) => (/^Q\d+$/.test(value) ? value : null);

// Identifiant musical de l'artiste (propriété P434 de Wikidata) et ses genres (P136).
// En cas d'homonymes, on garde celui qui a le plus de pages et de sites associés.
async function findArtist(name) {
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
  if (!MBID.test(id)) return null;
  const genres = (best.claims.P136 || []).map((c) => qid(c?.mainsnak?.datavalue?.value?.id)).filter(Boolean);
  return { id, genres };
}

// Genres Wikidata de plusieurs artistes, en une seule demande : { identifiant: [genres] }.
// En cas d'échec, aucun genre : le Flow fonctionne alors comme sans cette information.
async function genresOf(mbids) {
  const ids = mbids.filter((id) => MBID.test(id));
  if (!ids.length) return {};
  const query = `SELECT ?mbid ?genre WHERE { VALUES ?mbid { ${ids.map((id) => `"${id}"`).join(' ')} } ?a wdt:P434 ?mbid ; wdt:P136 ?genre . }`;
  try {
    const data = await getJSON(`https://query.wikidata.org/sparql?${new URLSearchParams({ query, format: 'json' })}`);
    const out = {};
    for (const row of data.results?.bindings || []) {
      const genre = qid(String(row.genre?.value || '').split('/').pop());
      if (genre) (out[row.mbid.value] ||= []).push(genre);
    }
    return out;
  } catch {
    return {};
  }
}

// Artistes similaires et genres : { genres, artists: [{ name, genres }] }, gardés 30 jours.
const NONE = { genres: [], artists: [] };
async function similarArtists(name) {
  const key = norm(name);
  const cache = read(SIMILAR_KEY, {});
  if (cache[key] && Date.now() - cache[key].at < SIMILAR_TIME) return cache[key];
  try {
    const artist = await findArtist(name);
    if (!artist) return NONE;
    const list = await getJSON(
      `https://labs.api.listenbrainz.org/similar-artists/json?artist_mbids=${artist.id}&algorithm=${ALGORITHM}`
    );
    const found = (Array.isArray(list) ? list : [])
      .filter((a) => typeof a?.name === 'string' && norm(a.name) && norm(a.name) !== key).slice(0, 25);
    const genres = await genresOf(found.map((a) => a.artist_mbid));
    const result = {
      at: Date.now(),
      genres: artist.genres,
      artists: found.map((a) => ({ name: a.name, genres: genres[a.artist_mbid] || [] }))
    };
    const entries = Object.entries({ ...read(SIMILAR_KEY, {}), [key]: result })
      .sort((a, b) => b[1].at - a[1].at).slice(0, 100);
    write(SIMILAR_KEY, Object.fromEntries(entries));
    return result;
  } catch {
    return NONE;
  }
}

// ---------------------------------------------------------------- Réserve
async function chooseSearches(favorites, data) {
  const known = new Set(favorites.map(norm));
  const used = new Set(data.used);
  const searches = new Map();
  const spare = [];
  const add = (name) => {
    if (searches.size < SEEDS * SIMILAR_PER_SEED) searches.set(norm(name), name);
  };

  // Un artiste « J'aime » pas utilisé récemment : d'autres titres de lui.
  const loved = shuffled(lovedNames(data)).find((n) => !used.has(norm(n)) && !isBlocked(data, n));
  if (loved) add(loved);

  const seeds = favorites.slice(0, SEEDS);
  const results = [];
  for (const seed of seeds) results.push(await similarArtists(seed));
  // Genres de tes artistes : les artistes similaires qui en partagent un passent d'abord,
  // puis ceux dont on ne connaît pas le genre, puis les autres.
  const mine = new Set(results.flatMap((r) => r.genres));
  const rank = (a) => (!mine.size || !a.genres.length ? 1 : a.genres.some((g) => mine.has(g)) ? 2 : 0);

  for (const [i, seed] of seeds.entries()) {
    const similar = shuffled(results[i].artists)
      .sort((a, b) => rank(b) - rank(a))
      .map((a) => a.name)
      .filter((n) => !known.has(norm(n)) && !isBlocked(data, n));
    // Pas d'artiste similaire : d'autres titres de l'artiste préféré.
    if (!similar.length) add(seed);
    // D'abord les artistes pas encore utilisés.
    const fresh = similar.filter((n) => !used.has(norm(n)) && !searches.has(norm(n)));
    fresh.slice(0, SIMILAR_PER_SEED).forEach(add);
    spare.push(fresh.slice(SIMILAR_PER_SEED), similar.filter((n) => used.has(norm(n))));
  }
  // Les autres artistes similaires complètent la sélection, les déjà utilisés en dernier.
  const rest = [...spare.filter((_, i) => i % 2 === 0), ...spare.filter((_, i) => i % 2)].flat();
  for (const name of rest) {
    if (searches.size >= SEEDS * SIMILAR_PER_SEED) break;
    add(name);
  }
  return [...searches.values()];
}

async function fill(key) {
  const stillHere = () => ownerKey() === key;
  const found = [];
  const searched = [];
  let error = null;

  if (!hasSeeds(load(key))) {
    const tracks = await YT.trendingMusic();
    found.push(...tracks.map((t) => ({ ...t, source: 'trending', group: norm(t.artist) })));
  } else {
    const liked = shuffled(Store.getTracks(Store.state.likedIds).filter((t) => t.fetchedAt));
    // Un artiste présent plusieurs fois dans les favoris a plus de chances d'être choisi.
    // Les artistes « J'aime » comptent comme des coups de cœur.
    const favorites = [...new Set(shuffled([...liked.map(mainArtist), ...lovedNames(load(key))]).filter(Boolean))]
      .filter((name) => !isBlocked(load(key), name));
    if (!favorites.length) throw new Error('Tes coups de cœur sont en cours d’actualisation.');
    const searches = await chooseSearches(favorites, load(key));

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
        searched.push(norm(artist));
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
  const inPool = songMatcher(pool);
  const perArtist = {};
  pool.forEach((t) => { perArtist[t.group] = (perArtist[t.group] || 0) + 1; });
  // Mélange les artistes avant la limite, pour qu'aucun ne prenne toute la place.
  for (const track of pickVaried(found, found.length)) {
    if (pool.length >= POOL_MAX) break;
    // Écarte les extraits très courts et les longues compilations.
    if (track.duration < 60 || track.duration > 600 || inPool.has(track)) continue;
    // Peu de titres par artiste : la réserve se vide plus vite et se remplit avec d'autres artistes.
    if ((perArtist[track.group] || 0) >= PER_ARTIST) continue;
    perArtist[track.group] = (perArtist[track.group] || 0) + 1;
    inPool.add(track);
    pool.push(track);
  }
  write(key, {
    ...data,
    pool: available({ ...data, pool }),
    used: [...new Set([...searched, ...data.used])].slice(0, USED_MAX),
    filledAt: error ? data.filledAt : Date.now()
  });
  if (error && !pool.length) throw error;
}

// Coups de cœur à reprendre : d'abord ceux pas encore entendus dans le Flow,
// puis ceux entendus il y a le plus longtemps. Note ceux choisis.
function pickLiked(data, nearby, count) {
  const order = new Map(data.likedUsed.map((id, i) => [id, i]));
  const never = data.likedUsed.length + 1;
  const picked = shuffled(Store.state.likedIds.filter((id) => !nearby.includes(id)))
    .sort((a, b) => (order.get(b) ?? never) - (order.get(a) ?? never))
    .slice(0, count);
  data.likedUsed = [...picked, ...data.likedUsed.filter((id) => !picked.includes(id))]
    .slice(0, LIKED_USED_MAX);
  return picked;
}

const filling = new Map();

export const Discover = {
  // Réserve suffisante et assez variée. Si elle vient d'être remplie, on ne relance
  // pas de recherches juste parce qu'il y a peu d'artistes.
  ready() {
    const data = load();
    const pool = available(data);
    if (pool.length < this.needed()) return false;
    return new Set(pool.map((t) => t.group)).size >= MIN_ARTISTS
      || Date.now() - data.filledAt < REFILL_DELAY;
  },

  // Avec moins de 3 coups de cœur, les découvertes complètent les 30 titres.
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
  // nearby = titres déjà dans la file : leurs coups de cœur ne sont pas repris tout de suite.
  take(nearby = []) {
    const key = ownerKey();
    const data = load(key);
    const fresh = pickVaried(available(data), this.needed());
    if (!fresh.length) return [];
    // S'il manque des découvertes, on garde la proportion 30 / 70.
    const likedCount = Math.min(FLOW_LIKED, Math.round((fresh.length * FLOW_LIKED) / FLOW_NEW));
    const liked = pickLiked(data, nearby, likedCount);
    const ids = fresh.map((t) => t.id);
    const used = new Set(ids);
    const heard = fresh.map(songEntry).filter(Boolean);
    write(key, {
      ...data,
      seen: [...ids, ...data.seen].slice(0, SEEN_MAX),
      songs: [...new Set([...heard, ...data.songs])].slice(0, SONGS_MAX),
      pool: data.pool.filter((t) => !used.has(t.id))
    });
    Store.remember(fresh);
    return shuffled([...liked, ...ids]);
  },

  // Plus de découvertes (limite du jour) : la suite avec les coups de cœur,
  // les moins entendus d'abord, pour que la musique continue.
  takeLiked(nearby = []) {
    const key = ownerKey();
    const data = load(key);
    const ids = pickLiked(data, nearby, FLOW_SIZE);
    write(key, data);
    return ids;
  },

  // « Je n'aime pas » : le titre n'est plus proposé, ni l'artiste au bout de 2 fois.
  // Renvoie true si l'artiste est maintenant écarté.
  dislike(track) {
    const key = ownerKey();
    const data = load(key);
    const artist = norm(mainArtist(track));
    if (!data.seen.includes(track.id)) data.seen = [track.id, ...data.seen].slice(0, SEEN_MAX);
    const song = songEntry(track);
    if (song && !data.songs.includes(song)) data.songs = [song, ...data.songs].slice(0, SONGS_MAX);
    if (artist) data.disliked[artist] = (data.disliked[artist] || 0) + 1;
    delete data.loved[artist];
    write(key, data);
    return Boolean(artist) && data.disliked[artist] >= DISLIKES_TO_BLOCK;
  },

  // Pouce en haut : l'artiste sert à trouver des découvertes (lui et des artistes
  // proches), sans ajouter le titre aux coups de cœur. Un 2e appui l'annule.
  // Renvoie true si l'artiste est maintenant noté « J'aime ».
  love(track) {
    const key = ownerKey();
    const data = load(key);
    const name = mainArtist(track);
    const artist = norm(name);
    if (!artist) return false;
    if (data.loved[artist]) {
      delete data.loved[artist];
    } else {
      delete data.disliked[artist];
      const entries = Object.entries({ ...data.loved, [artist]: { name, at: Date.now() } })
        .sort((a, b) => b[1].at - a[1].at).slice(0, LOVED_MAX);
      data.loved = Object.fromEntries(entries);
    }
    write(key, data);
    return Boolean(data.loved[artist]);
  },

  isLoved(track) {
    return Boolean(track && load().loved[norm(mainArtist(track))]);
  },

  // Un coup de cœur annule les « Je n'aime pas » de l'artiste.
  forgive(track) {
    const key = ownerKey();
    const data = load(key);
    const artist = norm(mainArtist(track));
    if (!data.disliked[artist]) return;
    delete data.disliked[artist];
    write(key, data);
  }
};
