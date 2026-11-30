// Clé YouTube de cet appareil, rangée séparément pour chaque compte.
// cloud.js la synchronise avec le compte. Elle n'est jamais dans les sauvegardes.

import { Store } from './store.js';

const GUEST = 'mm_yt_key';
const keyName = (owner) => (owner ? `${GUEST}_${owner}` : GUEST);
const pendingName = (owner) => `mm_yt_key_pending_${owner}`;

function write(name, value) {
  if (value) localStorage.setItem(name, value);
  else localStorage.removeItem(name);
}

export const Keys = {
  get(owner = Store.owner) {
    return localStorage.getItem(keyName(owner)) || '';
  },

  // Clé ajoutée ou supprimée par l'utilisatrice : à envoyer si elle a un compte.
  set(key) {
    const { owner } = Store;
    if (owner) write(pendingName(owner), '1');
    write(keyName(owner), key);
  },

  isPending(owner) {
    return localStorage.getItem(pendingName(owner)) === '1';
  },

  clearPending(owner) {
    write(pendingName(owner), '');
  },

  // Clé reçue du compte. Renvoie true si elle a changé sur cet appareil.
  receive(owner, key) {
    if (this.get(owner) === key) return false;
    write(keyName(owner), key);
    return true;
  },

  // Une clé ajoutée avant la connexion rejoint le premier compte qui n'en a pas.
  adoptGuestKey(owner) {
    const key = this.get(null);
    if (!key) return false;
    write(pendingName(owner), '1');
    write(keyName(owner), key);
    write(GUEST, '');
    return true;
  },

  // À la déconnexion : rien ne reste ici, sauf un changement pas encore envoyé.
  signOut(owner) {
    if (owner && !this.isPending(owner)) write(keyName(owner), '');
  }
};
