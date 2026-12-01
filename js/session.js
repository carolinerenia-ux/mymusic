// Reprise de l'écoute après un rechargement : file, titre et position.
// Gardée sur cet appareil, séparément pour chaque compte. Rien ne démarre tout seul.

import { Store } from './store.js';
import { Player } from './player.js';
import { isVideoId } from './library.js';

const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const RECENT = 6 * 60 * 60 * 1000;
const SAVE_EVERY = 5000;

let owner = Store.owner;
let lastSave = 0;

const queueName = () => `mm_session_${owner || 'local'}`;
const positionName = () => `mm_position_${owner || 'local'}`;

function read(name) {
  try {
    return JSON.parse(localStorage.getItem(name));
  } catch {
    return null;
  }
}

function write(name, value) {
  try {
    localStorage.setItem(name, JSON.stringify(value));
  } catch { /* stockage plein : pas de reprise, mais la lecture continue */ }
}

// Jamais pendant un changement de compte, ni quand rien n'a été lancé.
const canSave = () => Player.active && Player.currentId && owner === Store.owner;

export const Session = {
  // Les infos des titres aussi : certains (découvertes) ne sont pas dans la bibliothèque.
  saveQueue() {
    if (!canSave()) return;
    const { source, queue, shuffle, repeat, flow } = Player;
    write(queueName(), { source, queue, shuffle, repeat, flow, tracks: Store.getTracks(queue) });
    this.savePosition();
  },

  savePosition() {
    if (!canSave()) return;
    lastSave = Date.now();
    const { currentId: id, time, duration, playing } = Player;
    write(positionName(), { id, time, duration, playing, at: lastSave });
  },

  // Renvoie null si rien n'est à reprendre, sinon { recent } (écoute interrompue il y a peu).
  restore() {
    const saved = read(queueName());
    const position = read(positionName());
    const queue = Array.isArray(saved?.queue) ? saved.queue.filter(isVideoId) : [];
    const index = queue.indexOf(position?.id);
    const age = Date.now() - (Number(position?.at) || 0);
    if (index < 0 || age > MAX_AGE) {
      this.clear();
      return null;
    }

    // Ne remplace pas les infos plus récentes de la bibliothèque.
    const tracks = Array.isArray(saved.tracks) ? saved.tracks : [];
    Store.remember(tracks.filter((t) => isVideoId(t?.id)
      && t.fetchedAt > Store.getTrack(t.id).fetchedAt));

    const source = Array.isArray(saved.source) ? saved.source.filter(isVideoId) : [];
    const duration = Number(position.duration) || 0;
    const time = Math.max(0, Number(position.time) || 0);
    Player.restore({
      source: source.length === queue.length ? source : queue,
      queue,
      index,
      shuffle: saved.shuffle === true,
      repeat: saved.repeat === true,
      flow: saved.flow === true,
      time: duration && time > duration - 5 ? 0 : time, // chanson finie : on repart du début
      duration
    });
    return { recent: position.playing === true && age < RECENT };
  },

  clear() {
    localStorage.removeItem(queueName());
    localStorage.removeItem(positionName());
  },

  // Déconnexion ou autre compte : on efface la reprise du compte précédent.
  changeOwner() {
    if (owner === Store.owner) return;
    this.clear();
    owner = Store.owner;
  }
};

// Sur Android, le raccourci recharge l'onglet déjà ouvert et coupe la musique.
// Pendant la lecture, le navigateur demande donc confirmation : « Annuler » la garde.
function confirmLeave(event) {
  event.preventDefault();
  event.returnValue = true; // anciens navigateurs
}

window.addEventListener('mm-player-state', () => {
  Session.savePosition();
  if (Player.playing) window.addEventListener('beforeunload', confirmLeave);
  else window.removeEventListener('beforeunload', confirmLeave);
});
window.addEventListener('mm-player-time', () => {
  if (Date.now() - lastSave >= SAVE_EVERY) Session.savePosition();
});

// Dernière position avant que la page soit cachée, fermée ou rechargée.
function saveNow() {
  if (Player.playing) Player.tick();
  Session.savePosition();
}
window.addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveNow();
});
