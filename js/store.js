// Bibliothèque de cet appareil : favoris, playlists, historique et infos des titres.
// Elle fonctionne sans compte ; cloud.js la synchronise quand on est connectée.

import {
  RECENT_MAX, cleanLibrary, emptyLibrary, isLibrary, isVideoId, mergeLibrary, same
} from './library.js';

export { isVideoId };

const DAY = 24 * 60 * 60 * 1000;
const REFRESH_AFTER = 25 * DAY; // on actualise avant la limite
const EXPIRE_AFTER = 30 * DAY;  // les règles de l'API limitent la conservation à 30 jours
const LIBRARY = 'mm_library';
const stashKey = (owner) => `${LIBRARY}_${owner}`;

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function cleanTrack(t) {
  if (!t || !isVideoId(t.id)) return null;
  const cover = typeof t.cover === 'string' && t.cover.startsWith('https://') ? t.cover : '';
  return {
    id: t.id,
    title: String(t.title || 'Titre YouTube'),
    artist: String(t.artist || 'YouTube'),
    cover,
    duration: Number(t.duration) || 0,
    topic: t.topic === true, // version audio « Artiste - Topic »
    fetchedAt: Number(t.fetchedAt) || 0
  };
}

const catalog = new Map();

export const Store = {
  owner: null,            // compte propriétaire de cette bibliothèque, ou null sans compte
  state: emptyLibrary(),  // bibliothèque affichée
  base: emptyLibrary(),   // dernière version commune avec le compte en ligne

  load() {
    const saved = read(LIBRARY, null) || {
      // Ancien format, avant les comptes.
      state: {
        likedIds: read('mm_liked_ids', []),
        recentIds: read('mm_recent_ids', []),
        playlists: read('mm_playlists', [])
      }
    };
    this.owner = typeof saved.owner === 'string' ? saved.owner : null;
    this.state = cleanLibrary(saved.state);
    this.base = cleanLibrary(saved.base);
    const tracks = read('mm_tracks', []);
    this.remember(Array.isArray(tracks) ? tracks : []);
  },

  // Une seule clé : la bibliothèque et sa base changent toujours ensemble.
  save() {
    try {
      const { owner, state, base } = this;
      localStorage.setItem(LIBRARY, JSON.stringify({ owner, state, base }));
      localStorage.setItem('mm_tracks', JSON.stringify(this.savedTracks()));
      return true;
    } catch {
      window.dispatchEvent(new CustomEvent('mm-storage-error'));
      return false;
    }
  },

  // Après une modification faite par l'utilisatrice.
  persist() {
    this.save();
    window.dispatchEvent(new CustomEvent('mm-change'));
  },

  // -------------------------------------------------------------- Comptes
  hasUnsyncedChanges() {
    return !same(this.state, this.base);
  },

  // Les bibliothèques de deux comptes ne sont jamais mélangées. Celle créée
  // sans compte rejoint le premier compte connecté.
  switchOwner(owner) {
    if (owner === this.owner) return false;
    const stash = read(stashKey(owner), null);
    const stashed = cleanLibrary(stash?.state);
    if (this.owner) this.stash();
    this.state = this.owner ? stashed : mergeLibrary(emptyLibrary(), this.state, stashed);
    this.base = cleanLibrary(stash?.base);
    this.owner = owner;
    if (this.save()) localStorage.removeItem(stashKey(owner));
    return true;
  },

  stash() {
    const { state, base } = this;
    localStorage.setItem(stashKey(this.owner), JSON.stringify({ state, base }));
  },

  // Vide l'appareil ; ce qui n'est pas encore en ligne est mis de côté pour ce compte.
  signOut() {
    if (this.owner && this.hasUnsyncedChanges()) this.stash();
    this.owner = null;
    this.state = emptyLibrary();
    this.base = emptyLibrary();
    this.save();
  },

  // sent = ce qui a été envoyé. Garde les modifications faites pendant l'envoi.
  applySync(sent, merged) {
    const next = mergeLibrary(sent, this.state, merged);
    const changed = !same(next, this.state);
    this.state = next;
    this.base = merged;
    this.save();
    return changed;
  },

  // -------------------------------------------------------------- Titres
  remember(tracks) {
    for (const raw of tracks) {
      const track = cleanTrack(raw);
      if (track) catalog.set(track.id, track);
    }
  },

  getTrack(id) {
    const track = catalog.get(id);
    if (track && Date.now() - track.fetchedAt < EXPIRE_AFTER) return track;
    return { id, title: 'Titre à actualiser', artist: 'YouTube', cover: '', duration: 0, fetchedAt: 0 };
  },

  getTracks(ids) {
    return ids.map((id) => this.getTrack(id));
  },

  savedIds() {
    const { likedIds, recentIds, playlists } = this.state;
    return [...new Set([...likedIds, ...recentIds, ...playlists.flatMap((p) => p.trackIds)])];
  },

  staleIds() {
    return this.savedIds().filter((id) => Date.now() - (catalog.get(id)?.fetchedAt || 0) > REFRESH_AFTER);
  },

  savedTracks() {
    return this.savedIds()
      .map((id) => catalog.get(id))
      .filter((t) => t && Date.now() - t.fetchedAt < EXPIRE_AFTER);
  },

  isLiked(id) {
    return this.state.likedIds.includes(id);
  },

  toggleLike(id) {
    const added = !this.isLiked(id);
    this.state.likedIds = added
      ? [id, ...this.state.likedIds]
      : this.state.likedIds.filter((x) => x !== id);
    this.persist();
    return added;
  },

  recordRecent(id) {
    this.state.recentIds = [id, ...this.state.recentIds.filter((x) => x !== id)].slice(0, RECENT_MAX);
    this.persist();
  },

  // -------------------------------------------------------------- Playlists
  getPlaylist(id) {
    return this.state.playlists.find((p) => p.id === id);
  },

  createPlaylist(name, trackId = null) {
    this.state.playlists.unshift({
      id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name: name.slice(0, 80),
      trackIds: trackId ? [trackId] : []
    });
    this.persist();
  },

  deletePlaylist(id) {
    this.state.playlists = this.state.playlists.filter((p) => p.id !== id);
    this.persist();
  },

  toggleTrackInPlaylist(playlistId, trackId) {
    const pl = this.getPlaylist(playlistId);
    if (!pl) return false;
    const added = !pl.trackIds.includes(trackId);
    pl.trackIds = added ? [...pl.trackIds, trackId] : pl.trackIds.filter((x) => x !== trackId);
    this.persist();
    return added;
  },

  // -------------------------------------------------------------- Sauvegarde
  exportData() {
    return { ...this.state, tracks: this.savedTracks() };
  },

  // Accepte aussi les anciennes sauvegardes, sans la liste "tracks".
  importData(data) {
    if (!isLibrary(data)) throw new Error('Sauvegarde invalide');
    this.remember(Array.isArray(data.tracks) ? data.tracks : []);
    this.state = cleanLibrary(data);
    this.persist();
  }
};

Store.load();

// Garde plusieurs onglets MyMusic à jour sur le même appareil.
window.addEventListener('storage', (event) => {
  if (event.key !== LIBRARY) return;
  Store.load();
  window.dispatchEvent(new CustomEvent('mm-library-updated'));
});
