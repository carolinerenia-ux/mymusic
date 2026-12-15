// Affichage, actions et démarrage de l'application.

import { Store } from './store.js';
import { Player, shuffled } from './player.js';
import { placeVideo } from './player-view.js';
import { Session } from './session.js';
import { Fullscreen } from './fullscreen.js';
import { Discover } from './discover.js';
import { Cloud } from './cloud.js';
import { GENRES } from './genres.js';
import { cleanChannel, mainArtist, norm, splitTitle } from './titles.js';
import * as YT from './youtube-api.js';

const RECO_COUNT = 50; // limité par la réserve de découvertes de Mon Flow
const FLOW_AHEAD = 6; // Mon Flow s'allonge quand il reste ce nombre de titres

const $ = (id) => document.getElementById(id);
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const plural = (n, word = 'titre') => `${n} ${word}${n > 1 ? 's' : ''}`;
const FALLBACK_COVER = 'icons/icon-512.png';
const PLAYLIST_COVER = 'https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?auto=format&fit=crop&w=400&q=80';
const coverOf = (track) => track?.cover || FALLBACK_COVER;

const ICON = {
  heart: '<path stroke-linecap="round" stroke-linejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />',
  trash: '<path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />',
  more: '<path stroke-linecap="round" stroke-linejoin="round" d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" />',
  back: '<path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />',
  play: '<path d="M8 5v14l11-7z"/>',
  pause: '<path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>',
  spinner: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="40 100"/>'
};

// État d'un titre dans le lecteur : 'loading', 'playing', 'paused' ou '' (pas le titre en cours).
function playState(id) {
  if (Player.currentId !== id || !Player.active) return '';
  return Player.loading ? 'loading' : Player.playing ? 'playing' : 'paused';
}

// Icône lecture, pause ou roue de chargement.
function stateIcon(state, size) {
  if (state === 'loading') return `<svg class="${size} animate-spin" viewBox="0 0 24 24">${ICON.spinner}</svg>`;
  if (state === 'playing') return `<svg class="${size} fill-current" viewBox="0 0 24 24">${ICON.pause}</svg>`;
  return `<svg class="${size} fill-current ml-0.5" viewBox="0 0 24 24">${ICON.play}</svg>`;
}

const spinnerOverlay = (size) => `
  <div class="absolute inset-0 bg-black/55 flex items-center justify-center text-white">
    <svg class="${size} animate-spin" viewBox="0 0 24 24">${ICON.spinner}</svg>
  </div>`;

const view = {
  tab: 'home',
  genre: null,     // genre ou artiste affiché : { label, query }
  back: null,      // où revenir après une page d'artiste
  openPlaylist: null,
  pendingTrack: null,
  recommendations: [],
  trending: { region: 'FR', ids: [], loading: false, error: '' },
  recoStatus: '',
  flowBusy: false,
  flowExtending: false,
  seeking: false,
  // query : recherche affichée ; token : ignore les réponses arrivées trop tard.
  // more : { text, music } pour « Plus de résultats » ; next : page suivante YouTube.
  search: { query: '', ids: [], loading: false, error: '', token: 0, more: null, next: '', moreLoading: false }
};

// ---------------------------------------------------------------- Outils
function formatSeconds(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(Math.floor(sec % 60)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

function glowOf(id) {
  let hash = 0;
  for (const c of id) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${hash % 360} 85% 58%)`;
}

let toastTimer;
function showToast(message) {
  const banner = $('toastBanner');
  $('toastText').textContent = message;
  banner.classList.remove('opacity-0', '-translate-y-2');
  banner.classList.add('opacity-100', 'translate-y-0');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    banner.classList.add('opacity-0', '-translate-y-2');
    banner.classList.remove('opacity-100', 'translate-y-0');
  }, 2800);
}

function toggleModal(id, open) {
  $(id).classList.toggle('hidden', !open);
  $(id).classList.toggle('flex', open);
}

// Titre et artiste affichés. Rien n'est séparé tant que les vraies infos manquent.
const labelsOf = (track) => (track.fetchedAt ? splitTitle(track) : track);

function artistButton(track, artist) {
  if (!track.fetchedAt) return `<p class="text-xs text-[#8E8CA3] min-w-0">${esc(artist)}</p>`;
  return `<button data-action="openArtist" data-artist="${esc(mainArtist(track))}" title="Voir ses titres" class="min-w-0 py-0.5 text-left text-xs text-[#8E8CA3] break-words hover:text-white hover:underline transition">${esc(artist)}</button>`;
}

const emptyCard = (title, text) => `
  <div class="text-center py-10 px-4 rounded-2xl bg-[#16161F] border border-white/5 space-y-1.5">
    <p class="text-sm font-bold text-white">${esc(title)}</p>
    <p class="text-xs text-[#8E8CA3]">${esc(text)}</p>
  </div>`;

// ---------------------------------------------------------------- Listes
function trackRow(track, context, playlistId = null) {
  const liked = Store.isLiked(track.id);
  const current = Player.currentId === track.id;
  const state = playState(track.id);
  const { title, artist } = labelsOf(track);
  const id = esc(track.id);
  return `
    <div data-action="playTrack" data-id="${id}" data-context="${esc(context)}" class="flex items-center justify-between gap-3 p-2.5 rounded-2xl ${current ? 'bg-white/[0.09] border border-purple-500/35' : 'bg-[#16161F]/75 hover:bg-[#1F1F2C] border border-transparent'} cursor-pointer transition active:scale-[0.99]">
      <div class="flex items-center gap-3 min-w-0 flex-1">
        <div class="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 shadow-md">
          <img src="${esc(coverOf(track))}" alt="" loading="lazy" class="w-full h-full object-cover" />
          ${state === 'loading' ? spinnerOverlay('w-6 h-6') : ''}
          ${current && Player.playing ? `
            <div class="absolute inset-0 bg-black/55 flex items-end justify-center gap-1 pb-2.5">
              <span class="w-1 bg-[#FF2E93] rounded-full eq-1"></span>
              <span class="w-1 bg-[#A238FF] rounded-full eq-2"></span>
              <span class="w-1 bg-cyan-400 rounded-full eq-3"></span>
            </div>` : ''}
        </div>
        <div class="min-w-0 flex-1">
          <p class="text-sm font-bold ${current ? 'text-[#D49BFF]' : 'text-white'} leading-snug break-words">${esc(title)}</p>
          <div class="flex items-center gap-1.5 mt-0.5">
            <span class="text-[10px] px-1.5 py-0.2 rounded bg-white/10 text-white/75 font-medium shrink-0">${track.duration ? formatSeconds(track.duration) : 'YouTube'}</span>
            ${track.topic ? '<span title="Version audio : YouTube bloque parfois sa lecture ici" class="text-[10px] px-1.5 py-0.2 rounded bg-[#FF2E93]/20 text-[#FF8CC6] font-medium shrink-0">Audio</span>' : ''}
            ${artistButton(track, artist)}
          </div>
        </div>
      </div>
      <div class="flex items-center gap-1 shrink-0" data-action="noop">
        <button data-action="toggleLike" data-id="${id}" class="p-2 rounded-full ${liked ? 'text-[#FF2E93]' : 'text-white/40 hover:text-white'} transition active:scale-90" title="Coup de cœur">
          <svg class="w-5 h-5 ${liked ? 'fill-current heart-pop' : ''}" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">${ICON.heart}</svg>
        </button>
        ${playlistId ? `
          <button data-action="removeFromPlaylist" data-id="${id}" data-playlist="${esc(playlistId)}" class="p-2 rounded-full text-white/45 hover:text-red-400 transition" title="Retirer de la playlist">
            <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">${ICON.trash}</svg>
          </button>` : `
          <button data-action="openAddToPlaylist" data-id="${id}" class="p-2 rounded-full text-white/50 hover:text-white transition active:scale-90" title="Ajouter à une playlist">
            <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">${ICON.more}</svg>
          </button>`}
        <button data-action="rowPlay" data-id="${id}" data-context="${esc(context)}" class="ml-0.5 w-9 h-9 rounded-full ${state ? 'bg-gradient-to-r from-[#A238FF] to-[#FF2E93]' : 'bg-[#A238FF]'} text-white flex items-center justify-center shadow-md hover:scale-105 transition active:scale-90" title="${state === 'playing' ? 'Pause' : 'Écouter'}">
          ${stateIcon(state, 'w-4 h-4')}
        </button>
      </div>
    </div>`;
}

const trackList = (ids, context, playlistId) => Store.getTracks(ids)
  .map((t) => trackRow(t, context, playlistId)).join('');

// Pochette carrée avec bouton lecture (Écoutés récemment, Tendances).
const coverCards = (tracks, context) => tracks.map((track) => ({ track, state: playState(track.id), ...labelsOf(track) })).map(({ track, state, title, artist }) => `
    <div data-action="playTrack" data-id="${esc(track.id)}" data-context="${context}" class="w-32 shrink-0 space-y-2 cursor-pointer group">
      <div class="relative w-32 h-32 rounded-2xl overflow-hidden shadow-lg border border-white/10">
        <img src="${esc(coverOf(track))}" alt="" loading="lazy" class="w-full h-full object-cover group-hover:scale-105 transition duration-500" />
        <div class="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent"></div>
        ${state === 'loading' ? spinnerOverlay('w-8 h-8') : ''}
        <div class="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-[#A238FF] text-white flex items-center justify-center shadow-md opacity-95 group-hover:scale-110 transition">
          ${stateIcon(state, 'w-3.5 h-3.5')}
        </div>
      </div>
      <div>
        <p class="text-xs font-bold text-white leading-snug break-words">${esc(title)}</p>
        <p class="text-[11px] text-[#8E8CA3] break-words">${esc(artist)}</p>
      </div>
    </div>`).join('');

const chip = (label, active, attrs) => `<button ${attrs} class="shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition ${active ? 'bg-[#A238FF] text-white' : 'bg-white/[0.08] text-white/75 hover:bg-white/[0.14]'}">${esc(label)}</button>`;

// Artistes en vogue : les plus présents dans les tendances.
function trendingArtists(tracks) {
  const count = new Map();
  for (const t of tracks) {
    const name = mainArtist(t);
    if (norm(name)) count.set(name, (count.get(name) || 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name]) => name);
}

function renderTrending() {
  const { trending } = view;
  const tracks = Store.getTracks(trending.ids);
  $('trendingArtists').innerHTML = trendingArtists(tracks).map((name) => chip(name, false,
    `data-action="openArtist" data-artist="${esc(name)}"`)).join('');
  $('trendingArtistsBlock').classList.toggle('hidden', !tracks.length);
  $('trendingCarousel').innerHTML = tracks.length ? coverCards(tracks, 'trending')
    : `<p class="text-xs text-[#8E8CA3]">${esc(trending.loading ? 'Chargement…' : trending.error
      || (YT.getKey() ? 'Pas de tendances pour l’instant.' : 'Ajoute ta clé YouTube pour voir les tendances.'))}</p>`;
}

// Tendances en France (classement YouTube des clips les plus populaires) :
// 1 unité de quota par jour, pas de recherche.
async function loadTrending(region = view.trending.region) {
  view.trending = { region, ids: [], loading: true, error: '' };
  renderTrending();
  if (!YT.getKey()) {
    view.trending.loading = false;
    renderTrending();
    return;
  }
  try {
    const tracks = uniqueSongs(await YT.trendingMusic(region));
    if (view.trending.region !== region) return;
    Store.remember(tracks);
    view.trending.ids = tracks.map((t) => t.id);
  } catch (err) {
    if (view.trending.region !== region) return;
    view.trending.error = err.message;
  }
  view.trending.loading = false;
  renderTrending();
}

function renderHome() {
  const recent = Store.getTracks(Store.state.recentIds);
  $('recentCountLabel').textContent = plural(recent.length);
  $('recentCarousel').innerHTML = recent.length ? coverCards(recent, 'recent')
    : '<p class="text-xs text-[#8E8CA3]">Lance un morceau pour voir ton historique ici.</p>';
  renderTrending();

  $('recommendationsList').innerHTML = view.recommendations.length
    ? trackList(view.recommendations, 'recommendations')
    : emptyCard('Pas encore de recommandations', view.recoStatus);
}

function renderGenres() {
  $('genreGrid').innerHTML = GENRES.map((g, i) => `
    <button data-action="selectGenre" data-index="${i}" class="relative overflow-hidden h-24 rounded-2xl p-3.5 bg-gradient-to-br ${g.gradient} border border-white/10 text-left flex flex-col justify-between shadow-lg hover:scale-[1.02] active:scale-[0.98] transition">
      <span class="text-[10px] font-semibold uppercase tracking-wider text-white/75">${esc(g.tag)}</span>
      <span class="text-sm font-extrabold text-white leading-tight">${esc(g.label)}</span>
      <div class="absolute -right-3 -bottom-3 w-14 h-14 rounded-full bg-white/15 blur-md pointer-events-none"></div>
    </button>`).join('');
}

// Titres déjà enregistrés qui correspondent au texte saisi.
function localMatches(text) {
  const q = text.toLowerCase();
  return Store.savedTracks()
    .filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(q))
    .map((t) => t.id);
}

// Titres actuellement affichés dans la recherche.
function visibleSearchIds() {
  const text = $('searchInput').value.trim();
  const wanted = text || view.genre?.query || '';
  return view.search.query === wanted ? view.search.ids : localMatches(text);
}

function renderSearch() {
  const text = $('searchInput').value.trim();
  const { search, genre } = view;
  const submitted = search.query === (text || genre?.query || '');
  const showResults = Boolean(text || genre);

  $('clearSearchBtn').classList.toggle('hidden', !text);
  $('youtubeSearchBanner').classList.toggle('hidden', !text);
  $('youtubeSearchText').textContent = YT.parseVideoLink(text)
    ? 'Ajouter ce lien YouTube'
    : `Rechercher "${text}" sur YouTube`;
  $('genreGridContainer').classList.toggle('hidden', showResults);
  $('searchResultsContainer').classList.toggle('hidden', !showResults);
  $('playResultsBtn').classList.add('hidden');
  if (!showResults) return;

  $('genreBackBtn').classList.toggle('hidden', !genre || Boolean(text));
  $('searchResultsHeading').textContent = !text ? genre.label
    : submitted ? `Résultats pour "${text}"` : 'Dans ta bibliothèque';

  // Genre : populaires ou nouveautés du mois.
  const genreTabs = genre && !genre.artist && !text ? `
    <div class="flex gap-2 pb-1">
      ${chip('Populaires', !genre.recent, `data-action="selectGenre" data-index="${genre.index}"`)}
      ${chip('Nouveautés du mois', genre.recent, `data-action="selectGenre" data-index="${genre.index}" data-recent="1"`)}
    </div>` : '';
  const list = $('searchResultsList');
  if (submitted && (search.loading || search.error)) {
    $('searchResultsCount').textContent = '';
    list.innerHTML = genreTabs + (search.loading
      ? emptyCard('Recherche en cours…', 'Les titres arrivent de YouTube.')
      : emptyCard('Recherche impossible', search.error));
    return;
  }
  const ids = visibleSearchIds();
  $('searchResultsCount').textContent = plural(ids.length);
  $('playResultsBtn').classList.toggle('hidden', ids.length < 2);
  const moreButton = submitted && search.next && search.more ? `
    <button data-action="loadMore" ${search.moreLoading ? 'disabled' : ''} class="w-full mt-1 py-3 rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-xs font-bold text-white transition">
      ${search.moreLoading ? 'Chargement…' : 'Plus de résultats <span class="font-medium text-white/55">(1 recherche)</span>'}
    </button>` : '';
  list.innerHTML = genreTabs + (ids.length ? trackList(ids, 'search') + moreButton
    : submitted ? emptyCard('Aucun résultat', 'Essaie avec un autre titre ou artiste.')
      : emptyCard('Rien dans ta bibliothèque', 'Appuie sur « Rechercher » pour chercher sur YouTube.'));
}

function renderFavorites() {
  const ids = Store.state.likedIds;
  $('favoritesCountText').textContent = `${plural(ids.length)} enregistré${ids.length > 1 ? 's' : ''}`;
  $('favoritesTrackList').innerHTML = ids.length ? trackList(ids, 'favorites')
    : emptyCard('Aucun coup de cœur', "Appuie sur le cœur d'un morceau pour le retrouver ici.");
}

function renderPlaylists() {
  const area = $('playlistsContentArea');
  const pl = view.openPlaylist && Store.getPlaylist(view.openPlaylist);

  if (pl) {
    const id = esc(pl.id);
    area.innerHTML = `
      <div class="space-y-4">
        <button data-action="closePlaylist" class="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8E8CA3] hover:text-white">
          <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2">${ICON.back}</svg>
          <span>Retour aux playlists</span>
        </button>
        <div class="flex items-center gap-4 p-4 rounded-3xl bg-[#16161F] border border-white/10">
          <img src="${esc(pl.trackIds.length ? coverOf(Store.getTrack(pl.trackIds[0])) : PLAYLIST_COVER)}" alt="" class="w-20 h-20 rounded-2xl object-cover shadow-lg shrink-0" />
          <div class="min-w-0 flex-1 space-y-1.5">
            <h2 class="text-xl font-extrabold text-white truncate">${esc(pl.name)}</h2>
            <p class="text-xs text-[#8E8CA3]">${plural(pl.trackIds.length)}</p>
            <div class="flex items-center gap-2 pt-1">
              <button data-action="playPlaylist" data-id="${id}" class="px-4 py-1.5 rounded-full bg-gradient-to-r from-[#A238FF] to-[#FF2E93] text-white text-xs font-bold shadow-md">Écouter</button>
              <button data-action="deletePlaylist" data-id="${id}" class="px-3 py-1.5 rounded-full bg-white/10 hover:bg-red-500/20 text-xs font-semibold text-red-300">Supprimer</button>
            </div>
          </div>
        </div>
        <div class="space-y-2">
          ${pl.trackIds.length ? trackList(pl.trackIds, `playlist:${pl.id}`, pl.id)
            : `<p class="text-center py-8 text-xs text-[#8E8CA3]">Playlist vide. Appuie sur ⋮ à côté d'un titre pour l'ajouter.</p>`}
        </div>
      </div>`;
    return;
  }

  view.openPlaylist = null;
  const { playlists } = Store.state;
  area.innerHTML = playlists.length ? `
    <div class="grid grid-cols-2 gap-3">
      ${playlists.map((p) => `
        <div data-action="openPlaylist" data-id="${esc(p.id)}" class="group min-w-0 rounded-2xl bg-[#16161F] hover:bg-[#1F1F2C] border border-white/[0.06] p-2.5 space-y-2.5 cursor-pointer transition">
          <div class="relative aspect-square w-full rounded-xl overflow-hidden shadow-md">
            <img src="${esc(p.trackIds.length ? coverOf(Store.getTrack(p.trackIds[0])) : PLAYLIST_COVER)}" alt="" class="w-full h-full object-cover group-hover:scale-105 transition duration-500" />
            <button data-action="playPlaylist" data-id="${esc(p.id)}" title="Écouter" class="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-gradient-to-r from-[#A238FF] to-[#FF2E93] text-white flex items-center justify-center shadow-lg opacity-95 hover:scale-110 transition">
              <svg class="w-4 h-4 fill-current ml-0.5" viewBox="0 0 24 24">${ICON.play}</svg>
            </button>
          </div>
          <div class="px-0.5">
            <p class="text-xs font-bold text-white truncate">${esc(p.name)}</p>
            <p class="text-[11px] text-[#8E8CA3]">${plural(p.trackIds.length)}</p>
          </div>
        </div>`).join('')}
    </div>` : emptyCard('Aucune playlist', 'Appuie sur « Créer une playlist » pour commencer.');
}

function renderAddModal() {
  const track = Store.getTrack(view.pendingTrack);
  const { title, artist } = labelsOf(track);
  $('addModalTrackSubtitle').textContent = `${title} — ${artist}`;
  $('addModalPlaylistsList').innerHTML = Store.state.playlists.map((pl) => {
    const added = pl.trackIds.includes(view.pendingTrack);
    return `
      <button data-action="togglePlaylistTrack" data-id="${esc(pl.id)}" class="w-full flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#0B0B0F] hover:bg-white/[0.06] border border-white/10 text-left transition">
        <div class="min-w-0">
          <p class="text-xs font-bold text-white truncate">${esc(pl.name)}</p>
          <p class="text-[11px] text-[#8E8CA3]">${plural(pl.trackIds.length)}</p>
        </div>
        <span class="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold ${added ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-white/75'}">${added ? 'Ajouté ✓' : '+ Ajouter'}</span>
      </button>`;
  }).join('');
}

// ---------------------------------------------------------------- Lecteur
function renderPlayer() {
  const id = Player.currentId;
  const track = id ? Store.getTrack(id)
    : { title: 'Choisis un titre', artist: 'Il se lira ici', cover: '', duration: 0 };
  const { title, artist } = labelsOf(track);
  $('fullArtistText').dataset.artist = track.fetchedAt ? mainArtist(track) : '';
  const loved = Boolean(id && Discover.isLoved(track));
  $('loveBtn').classList.toggle('text-[#A238FF]', loved);
  $('loveBtn').classList.toggle('text-white/70', !loved);
  $('loveBtn').querySelector('svg').classList.toggle('fill-current', loved);

  for (const prefix of ['mini', 'full']) {
    $(`${prefix}CoverImg`).src = coverOf(track);
    $(`${prefix}TitleText`).textContent = title;
    $(`${prefix}ArtistText`).textContent = artist;
    const liked = Boolean(id && Store.isLiked(id));
    const btn = $(`${prefix}HeartBtn`);
    btn.classList.toggle('text-[#FF2E93]', liked);
    btn.classList.toggle('text-white/70', !liked);
    btn.querySelector('svg').classList.toggle('fill-current', liked);
  }

  for (const [name, on] of [['shuffle', Player.shuffle], ['repeat', Player.repeat]]) {
    $(`${name}ToggleBtn`).classList.toggle('text-[#A238FF]', on);
    $(`${name}ToggleBtn`).classList.toggle('text-white/60', !on);
  }
  const loading = Player.active && Player.loading;
  for (const prefix of ['mini', 'full']) {
    const icon = $(`${prefix}PlayPauseIcon`);
    icon.innerHTML = loading ? ICON.spinner : Player.playing ? ICON.pause : ICON.play;
    icon.classList.toggle('ml-0.5', !loading && !Player.playing);
    icon.classList.toggle('animate-spin', loading);
  }
  $('miniEqualizer').classList.toggle('hidden', !Player.playing);
  renderTime();

  const glow = id ? glowOf(id) : '#A238FF';
  $('topAmbientGlow').style.background = `radial-gradient(circle, ${glow} 0%, #FF2E93 65%, transparent 100%)`;
  $('fullPlayerGlow').style.background = `radial-gradient(circle at 50% 28%, ${glow}, #0B0B0F 76%)`;
}

function renderTime() {
  const id = Player.currentId;
  const duration = Player.duration || (id ? Store.getTrack(id).duration : 0);
  const scrubber = $('fullScrubber');
  $('miniProgressFill').style.width = duration ? `${Math.min(100, (Player.time / duration) * 100)}%` : '0%';
  scrubber.disabled = !Player.active || !Player.duration;
  if (view.seeking) return;
  scrubber.max = Math.max(1, Math.floor(duration));
  scrubber.value = Math.floor(Player.time);
  renderTimeLabels(Player.time, duration);
}

// Un lien YouTube ne donne pas la durée : on l'enregistre dès que le lecteur la connaît.
function saveDuration() {
  const id = Player.currentId;
  const duration = Math.round(Player.duration);
  if (!id || !duration || !Player.playing) return;
  const track = Store.getTrack(id);
  if (!track.fetchedAt || track.duration) return;
  Store.remember([{ ...track, duration }]);
  Store.save();
  renderAll();
}

function renderTimeLabels(time, duration) {
  $('timeElapsedLabel').textContent = formatSeconds(time);
  $('timeRemainingLabel').textContent = `-${formatSeconds(Math.max(0, duration - time))}`;
}

function renderAll() {
  renderHome();
  renderSearch();
  renderFavorites();
  renderPlaylists();
  renderPlayer();
}

function listenTo(ids, startId, emptyMessage) {
  if (!ids.length) {
    showToast(emptyMessage);
    return;
  }
  Player.setQueue(ids, startId);
  Player.start();
}

// Mon Flow continue : ajoute des titres quand la fin approche. La réserve est utilisée
// d'abord ; de nouvelles recherches ne partent que si elle ne suffit plus.
async function extendFlow() {
  const almostDone = () => Player.flow && Player.queue.length - Player.index <= FLOW_AHEAD;
  if (!almostDone() || view.flowExtending || !YT.getKey()) return;
  const { owner } = Store;
  view.flowExtending = true;
  await Discover.prepare().catch(() => {}); // limite atteinte : on prend ce qui reste
  view.flowExtending = false;
  if (Store.owner !== owner || !almostDone()) return;
  if (Player.extend(Discover.take(Player.nearby()))) Session.saveQueue();
  else if (Player.extend(Discover.takeLiked(Player.nearby()))) {
    Session.saveQueue();
    showToast('Plus de découvertes pour l’instant : ton Flow continue avec tes coups de cœur');
  }
  showRecommendations();
}

function idsFor(context, id) {
  if (context === 'favorites') return Store.state.likedIds;
  if (context === 'recent') return Store.state.recentIds;
  if (context === 'recommendations') return view.recommendations;
  if (context === 'trending') return view.trending.ids;
  if (context === 'search') return visibleSearchIds();
  if (context.startsWith('playlist:')) {
    return Store.getPlaylist(context.slice('playlist:'.length))?.trackIds || [id];
  }
  return [id];
}

// ---------------------------------------------------------------- YouTube
// load() renvoie des titres, ou { tracks, next, more } si on peut en demander d'autres.
async function runSearch(query, load) {
  const token = ++view.search.token;
  view.search = { query, ids: [], loading: true, error: '', token, more: null, next: '', moreLoading: false };
  renderSearch();
  try {
    const result = await load();
    if (view.search.token !== token) return;
    const tracks = Array.isArray(result) ? result : result.tracks;
    if (!Array.isArray(result)) Object.assign(view.search, { next: result.next, more: result.more });
    Store.remember(tracks);
    view.search.ids = tracks.map((t) => t.id);
  } catch (err) {
    if (view.search.token !== token) return;
    view.search.error = err.message;
  }
  view.search.loading = false;
  renderSearch();
}

// Lives, concerts et sessions : après les clips et les versions studio.
const LIVE = /\b(live|concert|session|tour|festival|unplugged|showcase|en direct|acoustic|acoustique)\b/i;

// Titres de l'artiste, sans doublons ni longues compilations. S'il y en a trop peu
// à son nom, on garde tous les résultats. Les plus écoutés d'abord, les lives à la fin.
// Le tri a lieu avant les doublons : on garde la version la plus vue (souvent le clip).
function artistTracks(tracks, artist) {
  const key = norm(artist);
  const own = tracks.filter((t) => norm(`${splitTitle(t).artist} ${t.artist}`).includes(key));
  const titles = new Set();
  const live = (t) => (LIVE.test(t.title) ? 1 : 0);
  const sorted = [...(own.length >= 3 ? own : tracks)]
    .sort((a, b) => audioLast(a, b) || live(a) - live(b) || (b.views || 0) - (a.views || 0));
  return sorted.filter((t) => {
    const title = norm(splitTitle(t).title);
    if (t.duration < 60 || t.duration > 900 || titles.has(title)) return false;
    titles.add(title);
    return true;
  });
}

// Chaînes officielles de l'artiste parmi les résultats (par exemple « Artiste » et
// « ArtisteVEVO »), la plus présente d'abord.
function artistChannels(tracks, artist) {
  const key = norm(artist);
  const count = new Map();
  for (const t of tracks) {
    if (t.channelId && !t.topic && norm(cleanChannel(t.artist)) === key) count.set(t.channelId, (count.get(t.channelId) || 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id]) => id);
}

// Tous les titres d'un artiste : la recherche (les plus connus d'abord), puis toutes
// les vidéos de ses chaînes officielles. Renvoie null si le texte n'est pas un artiste.
// Les chaînes ne coûtent pas de recherche ; en cas d'échec, on garde la recherche.
async function artistSearch(artist, found) {
  const channels = artistChannels(found, artist);
  if (!channels.length) return null;
  const uploads = await Promise.allSettled(channels.map(YT.channelTracks));
  return artistTracks([...found, ...uploads.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))], artist);
}

// Sans doublons (même titre du même artiste, clip ou paroles), ni extraits très
// courts ou longues compilations. Versions audio à la fin : gardées seulement s'il
// n'y a pas d'autre version du morceau.
const audioLast = (a, b) => (a.topic ? 1 : 0) - (b.topic ? 1 : 0);
function uniqueSongs(tracks) {
  const seen = new Set();
  return [...tracks].sort(audioLast).filter((t) => {
    const key = `${norm(mainArtist(t))}|${norm(splitTitle(t).title)}`;
    if (t.duration < 60 || t.duration > 900 || seen.has(t.id) || seen.has(key)) return false;
    seen.add(t.id);
    seen.add(key);
    return true;
  });
}

// « Plus de résultats » : les 50 suivants, seulement quand on appuie (1 recherche).
async function loadMore() {
  const { search } = view;
  if (!search.next || !search.more || search.moreLoading) return;
  search.moreLoading = true;
  renderSearch();
  try {
    const page = await YT.searchPage(search.more.text,
      { ...search.more, recent: Boolean(search.more.recent), pageToken: search.next });
    if (view.search !== search) return; // une autre recherche a commencé
    const all = uniqueSongs([...Store.getTracks(search.ids), ...page.tracks]);
    const fresh = all.filter((t) => !search.ids.includes(t.id));
    Store.remember(fresh);
    search.ids = all.map((t) => t.id);
    search.next = page.next;
    if (!fresh.length) showToast(page.next ? 'Rien de nouveau sur cette page : réessaie' : 'Plus d’autres résultats');
  } catch (err) {
    showToast(err.message);
  }
  search.moreLoading = false;
  if (view.search === search) renderSearch();
}

// « Artiste + titre » : si un résultat vient de la chaîne d'un artiste dont le nom est
// dans le texte, on cherche aussi le titre parmi toutes ses vidéos (sans recherche
// en plus). L'API classe parfois mal le clip officiel, que YouTube trouve tout de suite.
async function titleOnArtistChannel(text, found) {
  const query = norm(text);
  const count = new Map();
  for (const t of found) {
    const name = norm(cleanChannel(t.artist));
    if (t.channelId && !t.topic && name.length >= 3 && name !== query && query.includes(name)) {
      const entry = count.get(t.channelId) || { name, n: 0 };
      entry.n += 1;
      count.set(t.channelId, entry);
    }
  }
  const [best] = [...count].sort((a, b) => b[1].n - a[1].n);
  if (!best) return [];
  const rest = query.replace(best[1].name, '');
  if (rest.length < 2) return [];
  const uploads = await YT.channelTracks(best[0]).catch(() => []);
  return uploads.filter((t) => norm(t.title).includes(rest))
    .sort((a, b) => (LIVE.test(a.title) ? 1 : 0) - (LIVE.test(b.title) ? 1 : 0) || b.views - a.views);
}

function submitSearch() {
  const text = $('searchInput').value.trim();
  if (!text) return;
  const linkId = YT.parseVideoLink(text);
  if (linkId) {
    runSearch(text, async () => {
      const track = await YT.trackFromLink(linkId);
      if (track.topic) showToast('Version audio souvent bloquée par YouTube : choisis plutôt le clip officiel');
      return [track];
    });
  } else if (!YT.getKey()) {
    openEngine();
    showToast('Ajoute ta clé YouTube, ou colle un lien YouTube');
  } else {
    // Juste un nom d'artiste : tous ses titres.
    runSearch(text, async () => {
      const page = await YT.searchPage(text, { music: false, audio: true });
      const more = { text, music: false, audio: true };
      const artist = await artistSearch(text, page.tracks);
      const exact = artist ? [] : await titleOnArtistChannel(text, page.tracks);
      return { tracks: artist || uniqueSongs([...exact, ...page.tracks]), next: page.next, more };
    });
  }
}

// Prépare les découvertes de Mon Flow et en montre quelques-unes sur l'accueil.
async function loadRecommendations() {
  const { owner } = Store;
  if (!YT.getKey()) {
    view.recommendations = [];
    view.recoStatus = 'Ajoute ta clé YouTube avec le bouton en haut pour en recevoir.';
    renderHome();
    return;
  }
  view.recoStatus = 'Chargement…';
  showRecommendations();
  try {
    await Discover.prepare();
    view.recoStatus = 'Ajoute des coups de cœur pour en recevoir d’autres.';
  } catch (err) {
    view.recoStatus = err.message;
  }
  if (Store.owner === owner) showRecommendations();
}

function showRecommendations() {
  const tracks = Discover.preview(RECO_COUNT);
  Store.remember(tracks);
  view.recommendations = tracks.map((t) => t.id);
  renderHome();
}

// Avec une clé : API YouTube. Sans clé, ou si elle échoue : liens publics.
let refreshing = false;
async function refreshSavedTracks() {
  if (refreshing || !Store.staleIds().length) return;
  refreshing = true;
  try {
    if (YT.getKey()) {
      await YT.fetchTracks(Store.staleIds()).then((t) => Store.remember(t), () => {});
    }
    const missing = Store.staleIds();
    for (let i = 0; i < missing.length; i += 5) {
      const results = await Promise.allSettled(missing.slice(i, i + 5).map(YT.trackFromLink));
      Store.remember(results.filter((r) => r.status === 'fulfilled').map((r) => r.value));
    }
    Store.save();
    renderAll();
  } finally {
    refreshing = false;
  }
}

// ---------------------------------------------------------------- Compte
const CLOUD_LABELS = {
  off: 'Sur cet appareil',
  signedOut: 'Non connectée',
  syncing: 'Synchronisation…',
  synced: 'Synchronisé • Cloud',
  error: 'En attente de synchronisation'
};

function renderAccount() {
  const { status, user } = Cloud;
  const ok = status === 'synced' || status === 'syncing';
  $('cloudStatus').textContent = CLOUD_LABELS[status];
  $('favoritesSyncLabel').textContent = ok ? CLOUD_LABELS[status] : 'Sur cet appareil';
  $('cloudStatus').classList.toggle('text-emerald-400', ok);
  $('cloudStatus').classList.toggle('text-amber-400', !ok);
  for (const id of ['cloudDot', 'profileDot']) {
    $(id).classList.toggle('bg-emerald-400', ok);
    $(id).classList.toggle('bg-amber-400', !ok);
  }
  $('accountEmail').textContent = user?.email || 'Non connectée';
  $('accountText').textContent = status === 'off'
    ? 'Les comptes ne sont pas encore configurés. Ta bibliothèque reste sur cet appareil.'
    : user ? 'Tes coups de cœur, playlists et écoutes récentes te suivent sur tous tes appareils.'
      : 'Connecte-toi pour retrouver tes playlists sur tous tes appareils.';
  $('loginForm').classList.toggle('hidden', status === 'off' || Boolean(user));
  $('accountActions').classList.toggle('hidden', !user);
  if (!user) $('passwordForm').classList.add('hidden');
  renderStats();
}

function renderFullscreen() {
  $('fullscreenBtn').classList.toggle('hidden', !Fullscreen.supported);
  $('fullscreenBtn').classList.toggle('flex', Fullscreen.supported);
  $('fullscreenLabel').textContent = Fullscreen.enabled
    ? 'Désactiver le plein écran' : 'Activer le plein écran';
}

function renderStats() {
  $('statFavCount').textContent = Store.state.likedIds.length;
  $('statPlaylistCount').textContent = Store.state.playlists.length;
  $('statRecentCount').textContent = Store.state.recentIds.length;
}

async function submitLogin() {
  const button = $('loginBtn');
  button.disabled = true;
  button.textContent = 'Connexion…';
  try {
    await Cloud.signIn($('loginEmail').value.trim(), $('loginPassword').value);
    showToast('Tu es connectée');
  } catch (err) {
    showToast(err.message);
  }
  $('loginPassword').value = '';
  button.disabled = false;
  button.textContent = 'Se connecter';
}

async function submitPassword() {
  try {
    await Cloud.changePassword($('newPassword').value);
    $('passwordForm').classList.add('hidden');
    showToast('Mot de passe modifié');
  } catch (err) {
    showToast(err.message);
  }
  $('newPassword').value = '';
}

// Compte différent : on ne garde rien de l'autre bibliothèque à l'écran.
function onOwnerChanged() {
  view.openPlaylist = null;
  view.pendingTrack = null;
  toggleModal('addToPlaylistModal', false);
  toggleModal('createPlaylistModal', false);
  Player.close();
  Session.changeOwner();
  restoreQueue();
  renderConnection();
  onLibraryUpdated();
}

// Reprend la dernière écoute, sinon prépare les écoutes récentes.
function restoreQueue() {
  const session = Session.restore();
  if (!session) Player.setQueue(Store.state.recentIds);
  return session;
}

// Clé reçue du compte, ajoutée ou supprimée.
function onKeyChanged() {
  renderConnection();
  loadTrending();
  refreshSavedTracks().finally(loadRecommendations);
}

function onLibraryUpdated() {
  if (!Player.queue.length) Player.setQueue(Store.state.recentIds);
  renderAll();
  renderStats();
  refreshSavedTracks().finally(loadRecommendations);
}

function openEngine() {
  const connected = Boolean(YT.getKey());
  $('youtubeKeyInput').value = '';
  $('youtubeKeyInput').placeholder = connected ? 'Clé enregistrée ✓' : 'Colle ta clé ici';
  $('removeKeyBtn').classList.toggle('hidden', !connected);
  $('keyLabel').textContent = Store.owner
    ? 'Ta clé YouTube (liée à ton compte) :'
    : 'Ta clé YouTube (gardée sur cet appareil) :';
  $('searchCountText').textContent = `${plural(YT.searchesToday(), 'recherche')} aujourd'hui sur cet appareil`;
  toggleModal('audioEngineModal', true);
}

function renderConnection() {
  const connected = Boolean(YT.getKey());
  $('connectionLabel').textContent = connected ? 'YouTube connecté' : 'Connecter YouTube';
  for (const id of ['connectionDot', 'engineDot']) {
    $(id).classList.toggle('bg-emerald-400', connected);
    $(id).classList.toggle('bg-amber-400', !connected);
  }
}

// ---------------------------------------------------------------- Sauvegarde
function exportBackup() {
  const payload = { app: 'MyMusic', exportedAt: new Date().toISOString(), data: Store.exportData() };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `mymusic-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Sauvegarde créée');
}

async function importBackup(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  if (!confirm(Cloud.user
    ? 'Remplacer ta bibliothèque par cette sauvegarde, sur tous tes appareils ?'
    : 'Remplacer la bibliothèque de cet appareil par cette sauvegarde ?')) return;
  try {
    Store.importData(JSON.parse(await file.text()).data);
  } catch {
    showToast('Fichier de sauvegarde non valide');
    return;
  }
  renderAll();
  actions.openProfile();
  showToast('Bibliothèque restaurée');
  refreshSavedTracks();
}

// ---------------------------------------------------------------- Actions
const actions = {
  noop() {},

  switchTab({ tab }) {
    view.tab = tab;
    for (const name of ['home', 'search', 'favorites', 'playlists']) {
      $(`view-${name}`).classList.toggle('hidden', name !== tab);
    }
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('text-[#A238FF]', btn.dataset.tab === tab);
      btn.classList.toggle('text-[#8E8CA3]', btn.dataset.tab !== tab);
    });
    if (tab === 'playlists') view.openPlaylist = null;
    renderAll();
    window.scrollTo({ top: 0 });
  },

  playTrack({ id, context }) { listenTo(idsFor(context, id), id); },
  // Bouton ▶ d'une ligne : met en pause ou relance le titre en cours, sinon lance ce titre.
  rowPlay({ id, context }) {
    if (playState(id)) Player.toggle();
    else actions.playTrack({ id, context });
  },
  playRecommendations() {
    listenTo(view.recommendations, undefined, 'Pas encore de recommandations');
  },
  playFavorites() {
    listenTo(shuffled(Store.state.likedIds), undefined, 'Ajoute d’abord des coups de cœur');
  },
  playPlaylist({ id }) {
    listenTo(Store.getPlaylist(id)?.trackIds || [], undefined, 'Cette playlist est vide');
  },
  async startFlow() {
    if (!YT.getKey()) {
      openEngine();
      showToast('Ajoute ta clé YouTube pour lancer ton Flow');
      return;
    }
    if (view.flowBusy) return;
    if (!Discover.ready()) {
      const { owner } = Store;
      const before = Player.currentId;
      const wasActive = Player.active;
      view.flowBusy = true;
      $('flowLabel').textContent = 'Préparation…';
      await loadRecommendations();
      view.flowBusy = false;
      $('flowLabel').textContent = 'Lancer le Flow';
      // Compte ou titre changé pendant la préparation : on ne coupe pas l'écoute.
      if (Store.owner !== owner || Player.currentId !== before || Player.active !== wasActive) return;
    }
    const ids = Discover.take();
    listenTo(ids, undefined, view.recoStatus || 'Pas assez de découvertes');
    if (ids.length) {
      Player.flow = true;
      Session.saveQueue();
      extendFlow(); // si le premier Flow est court
    }
    showRecommendations();
  },

  togglePlay() {
    if (Player.currentId) Player.toggle();
    else showToast('Choisis d’abord un titre');
  },
  nextTrack() { Player.next(); },
  prevTrack() { Player.previous(); },
  closeVideo() {
    Player.close();
    Session.clear();
  },
  toggleShuffle() {
    Player.toggleShuffle();
    Session.saveQueue();
    renderPlayer();
    showToast(Player.shuffle ? 'Lecture aléatoire activée' : 'Lecture aléatoire désactivée');
  },
  toggleRepeat() {
    Player.repeat = !Player.repeat;
    Session.saveQueue();
    renderPlayer();
    showToast(Player.repeat ? 'Répétition activée' : 'Répétition désactivée');
  },

  toggleLike({ id }) {
    const added = Store.toggleLike(id);
    if (added) Discover.forgive(Store.getTrack(id));
    showToast(added ? 'Ajouté aux Coups de cœur' : 'Retiré des Coups de cœur');
    renderAll();
  },
  dislikeCurrent() {
    const id = Player.currentId;
    if (!id) return;
    if (Store.isLiked(id)) {
      showToast('Retire d’abord ce titre de tes Coups de cœur');
      return;
    }
    const track = Store.getTrack(id);
    const blocked = Discover.dislike(track);
    showToast(blocked ? `${mainArtist(track)} ne sera plus proposé dans ton Flow`
      : 'Ce titre ne sera plus proposé dans ton Flow');
    showRecommendations();
    if (Player.active && Player.queue.length > 1) Player.next();
  },
  // Pouce en haut : plus de titres de cet artiste et d'artistes proches dans le Flow.
  loveCurrent() {
    const id = Player.currentId;
    if (!id) return;
    const track = Store.getTrack(id);
    const name = mainArtist(track);
    const loved = Discover.love(track);
    showToast(loved ? `Noté : plus de ${name} et d’artistes proches dans ton Flow`
      : `${name} n’est plus dans tes « J’aime »`);
    renderPlayer();
  },
  toggleLikeCurrent() {
    if (Player.currentId) actions.toggleLike({ id: Player.currentId });
  },

  submitSearch,
  loadMore,
  clearSearch() {
    $('searchInput').value = '';
    renderSearch();
  },
  // recent : nouveautés du mois (les plus vues parmi les sorties depuis 30 jours).
  selectGenre({ index, recent }) {
    if (!YT.getKey()) {
      openEngine();
      showToast('Ajoute ta clé YouTube pour voir les genres');
      return;
    }
    const g = GENRES[index];
    const options = { music: true, recent: Boolean(recent) };
    view.back = null;
    view.genre = { ...g, index, recent: options.recent, query: options.recent ? `${g.query} #nouveautes` : g.query };
    runSearch(view.genre.query, async () => {
      const page = await YT.searchPage(g.query, options);
      return { tracks: uniqueSongs(page.tracks), next: page.next, more: { text: g.query, ...options } };
    });
  },
  playTrending() { listenTo(view.trending.ids, undefined, 'Pas encore de tendances'); },
  resetGenre() {
    const { back } = view;
    view.genre = null;
    view.back = null;
    if (!back) {
      renderSearch();
      return;
    }
    // Retour d'une page d'artiste : même onglet, même recherche, même playlist.
    $('searchInput').value = back.text;
    view.genre = back.genre;
    view.search = { ...back.search, loading: false, token: view.search.token + 1 };
    if (back.search.loading) view.search.query = '';
    actions.switchTab({ tab: back.tab });
    view.openPlaylist = back.playlist;
    if (back.playlist) renderPlaylists();
  },
  // Même recherche que si on tape son nom : elle est gratuite si elle date de moins de 24 h.
  openArtist({ artist }) {
    if (!artist) return;
    if (!YT.getKey()) {
      toggleModal('fullPlayerModal', false);
      openEngine();
      showToast('Ajoute ta clé YouTube pour voir ses titres');
      return;
    }
    if (!view.genre?.artist) {
      view.back = {
        tab: view.tab,
        text: $('searchInput').value,
        genre: view.genre,
        search: view.search,
        playlist: view.openPlaylist
      };
    }
    toggleModal('fullPlayerModal', false);
    clearTimeout(typingTimer);
    $('searchInput').value = '';
    view.genre = { label: artist, query: `artiste:${artist}`, artist: true };
    actions.switchTab({ tab: 'search' });
    runSearch(view.genre.query, async () => {
      // Même recherche que si on tape son nom.
      const found = (await YT.searchPage(artist, { music: false, audio: true })).tracks;
      return (await artistSearch(artist, found)) || artistTracks(found, artist);
    });
  },
  playResults() { listenTo(visibleSearchIds(), undefined, 'Aucun titre à écouter'); },

  openPlaylist({ id }) { view.openPlaylist = id; renderPlaylists(); },
  closePlaylist() { view.openPlaylist = null; renderPlaylists(); },
  deletePlaylist({ id }) {
    if (!confirm('Supprimer cette playlist ?')) return;
    Store.deletePlaylist(id);
    renderAll();
    showToast('Playlist supprimée');
  },
  removeFromPlaylist({ id, playlist }) {
    Store.toggleTrackInPlaylist(playlist, id);
    renderAll();
    showToast('Titre retiré de la playlist');
  },
  openCreatePlaylist() {
    view.pendingTrack = null;
    actions.showCreatePlaylist();
  },
  createPlaylistForTrack() {
    toggleModal('addToPlaylistModal', false);
    actions.showCreatePlaylist();
  },
  showCreatePlaylist() {
    $('playlistNameInput').value = '';
    toggleModal('createPlaylistModal', true);
    $('playlistNameInput').focus();
  },
  confirmCreatePlaylist() {
    const name = $('playlistNameInput').value.trim();
    if (!name) {
      showToast('Saisis un nom de playlist');
      return;
    }
    Store.createPlaylist(name, view.pendingTrack);
    view.pendingTrack = null;
    toggleModal('createPlaylistModal', false);
    renderAll();
    showToast(`Playlist "${name}" créée`);
  },
  openAddToPlaylist({ id }) {
    view.pendingTrack = id;
    renderAddModal();
    toggleModal('addToPlaylistModal', true);
  },
  openAddCurrent() {
    if (Player.currentId) actions.openAddToPlaylist({ id: Player.currentId });
    else showToast('Choisis d’abord un titre');
  },
  togglePlaylistTrack({ id }) {
    const added = Store.toggleTrackInPlaylist(id, view.pendingTrack);
    renderAddModal();
    renderAll();
    showToast(added ? 'Ajouté à la playlist' : 'Retiré de la playlist');
  },

  openFullPlayer() { toggleModal('fullPlayerModal', true); },
  openProfile() {
    renderAccount();
    renderFullscreen();
    toggleModal('profileCloudModal', true);
  },
  async toggleFullscreen() {
    const done = await Fullscreen.toggle();
    renderFullscreen();
    if (!done) showToast('Ce navigateur a refusé le plein écran');
    else showToast(Fullscreen.enabled ? 'Plein écran activé' : 'Plein écran désactivé');
  },
  togglePasswordForm() { $('passwordForm').classList.toggle('hidden'); },
  async logout() {
    $('logoutBtn').disabled = true;
    try {
      showToast(await Cloud.signOut() ? 'Tu es déconnectée'
        : 'Déconnectée. Le reste sera envoyé quand tu te reconnecteras ici');
    } catch (err) {
      showToast(err.message);
    }
    $('logoutBtn').disabled = false;
  },
  openEngine,
  closeModal({ modal }) { toggleModal(modal, false); },
  async saveKey() {
    const key = $('youtubeKeyInput').value.trim();
    if (!key) {
      showToast('Colle d’abord ta clé YouTube');
      return;
    }
    YT.setKey(key);
    toggleModal('audioEngineModal', false);
    onKeyChanged();
    if (!Store.owner) showToast('Clé enregistrée sur cet appareil');
    else showToast(await Cloud.syncKey() ? 'Clé enregistrée dans ton compte'
      : 'Clé gardée ici : elle sera envoyée à ton compte plus tard');
  },
  async removeKey() {
    if (Store.owner && !confirm('Supprimer cette clé de ton compte, sur tous tes appareils ?')) return;
    YT.setKey('');
    toggleModal('audioEngineModal', false);
    onKeyChanged();
    if (!Store.owner) showToast('Clé supprimée de cet appareil');
    else showToast(await Cloud.syncKey() ? 'Clé supprimée de ton compte'
      : 'Clé supprimée ici : ton compte sera mis à jour plus tard');
  },
  exportBackup
};

// ---------------------------------------------------------------- Démarrage
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]');
  if (target) actions[target.dataset.action]?.(target.dataset);
});

// Une pochette qui ne charge pas est remplacée par l'icône de l'app.
document.addEventListener('error', (event) => {
  const img = event.target;
  if (img.tagName === 'IMG' && !img.src.endsWith(FALLBACK_COVER)) img.src = FALLBACK_COVER;
}, true);

// Relié en premier : le lecteur reste à jour même si un autre élément manque.
window.addEventListener('mm-track', (event) => {
  view.seeking = false;
  placeVideo();
  Store.recordRecent(event.detail);
  Session.saveQueue();
  renderAll();
  extendFlow();
});
window.addEventListener('mm-player-state', renderAll);
window.addEventListener('mm-player-time', () => {
  saveDuration();
  renderTime();
});
window.addEventListener('mm-player-closed', () => {
  view.seeking = false;
  placeVideo();
  renderAll();
});
window.addEventListener('mm-player-message', (event) => showToast(event.detail));

let typingTimer;
$('searchInput').addEventListener('input', () => {
  clearTimeout(typingTimer);
  typingTimer = setTimeout(renderSearch, 400);
});
$('searchInput').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  clearTimeout(typingTimer);
  event.target.blur();
  submitSearch();
});
$('playlistNameInput').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') actions.confirmCreatePlaylist();
});
$('fullScrubber').addEventListener('input', (event) => {
  view.seeking = true;
  renderTimeLabels(Number(event.target.value), Player.duration);
});
$('fullScrubber').addEventListener('change', (event) => {
  view.seeking = false;
  Player.seek(Number(event.target.value));
});
$('backupInput').addEventListener('change', (event) => importBackup(event.target));
$('loginForm').addEventListener('submit', (event) => {
  event.preventDefault();
  submitLogin();
});
$('passwordForm').addEventListener('submit', (event) => {
  event.preventDefault();
  submitPassword();
});
window.addEventListener('mm-cloud', renderAccount);
window.addEventListener('mm-owner-changed', onOwnerChanged);
window.addEventListener('mm-key-changed', onKeyChanged);
window.addEventListener('mm-library-updated', onLibraryUpdated);
window.addEventListener('mm-storage-error', () => showToast('Stockage plein : modification non enregistrée'));

const hour = new Date().getHours();
$('greetingTitle').textContent = hour >= 18 || hour < 5 ? 'Bonsoir' : 'Bonjour';
const lastSession = restoreQueue();
renderGenres();
renderConnection();
renderAll();
renderAccount();
if (lastSession?.recent) showToast('Touche ▶ pour reprendre ta musique');
refreshSavedTracks().finally(loadRecommendations);
loadTrending();
Cloud.start();
Player.preload();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
