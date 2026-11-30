// Connexion aux comptes et synchronisation de la bibliothèque avec Supabase.
// Envoyés : identifiants des titres, noms de playlists et, dans une table à part, clé YouTube.

import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { Store } from './store.js';
import { Keys } from './key-store.js';
import { cleanLibrary, emptyLibrary, isLibrary, mergeLibrary, same } from './library.js';

const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';
const SYNC_DELAY = 1500;
const MAX_TRIES = 5;

let client = null;
let starting = null;
let running = null;
let again = false;
let timer;
let keyQueue = Promise.resolve();

const emit = (name) => window.dispatchEvent(new CustomEvent(name));

function messageOf(error) {
  const code = error?.code || '';
  if (code === 'invalid_credentials') return 'E-mail ou mot de passe incorrect.';
  if (code === 'weak_password') return 'Ce mot de passe est trop simple.';
  if (code === 'same_password') return 'Choisis un mot de passe différent.';
  if (code === 'reauthentication_needed') return 'Déconnecte-toi, reconnecte-toi, puis réessaie.';
  if (error?.status === 429) return 'Trop d’essais. Attends un peu, puis réessaie.';
  return 'Le service en ligne ne répond pas. Réessaie plus tard.';
}

export const Cloud = {
  configured: Boolean(SUPABASE_URL && SUPABASE_KEY),
  user: null,
  // off : pas configuré | signedOut | syncing | synced | error
  status: SUPABASE_URL && SUPABASE_KEY ? 'signedOut' : 'off',

  setStatus(status) {
    this.status = status;
    emit('mm-cloud');
  },

  // Chargé à part : MyMusic s'ouvre même si Supabase ne répond pas.
  start() {
    if (!this.configured || client) return Promise.resolve(client);
    starting ||= import(SDK).then(({ createClient }) => {
      client = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { detectSessionInUrl: false } });
      // setTimeout : Supabase déconseille de l'appeler directement dans cette fonction.
      client.auth.onAuthStateChange((_event, session) => {
        setTimeout(() => this.onSession(session), 0);
      });
      return client;
    }).catch(() => {
      starting = null;
      if (Store.owner) this.setStatus('error');
      return null;
    });
    return starting;
  },

  onSession(session) {
    const user = session?.user;
    if (!user) {
      this.user = null;
      this.setStatus('signedOut');
      return;
    }
    const isNew = this.user?.id !== user.id;
    this.user = { id: user.id, email: user.email };
    if (Store.switchOwner(user.id)) emit('mm-owner-changed');
    if (isNew) {
      this.sync();
      this.syncKey();
    } else {
      emit('mm-cloud');
    }
  },

  async signIn(email, password) {
    if (!await this.start()) throw new Error(messageOf());
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw new Error(messageOf(error));
  },

  async changePassword(password) {
    if (!await this.start()) throw new Error(messageOf());
    const { error } = await client.auth.updateUser({ password });
    if (error) throw new Error(messageOf(error));
  },

  // Déconnecte seulement cet appareil. Renvoie false si des changements restent à envoyer.
  async signOut() {
    if (!await this.start()) throw new Error(messageOf());
    clearTimeout(timer);
    const owner = this.user?.id;
    await Promise.all([this.sync(), this.syncKey()]);
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) throw new Error(messageOf(error));
    const complete = !Store.hasUnsyncedChanges() && !(owner && Keys.isPending(owner));
    this.user = null;
    Keys.signOut(owner);
    Store.signOut();
    this.setStatus('signedOut');
    emit('mm-owner-changed');
    return complete;
  },

  schedule() {
    if (!this.user) return;
    clearTimeout(timer);
    timer = setTimeout(() => this.sync(), SYNC_DELAY);
  },

  // Une seule synchronisation à la fois. Un appel pendant ce temps en relance une.
  sync() {
    if (!client || !this.user) return Promise.resolve(false);
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      let ok;
      do {
        again = false;
        ok = await this.syncOnce();
      } while (again && ok);
      return ok;
    })().finally(() => { running = null; });
    return running;
  },

  async syncOnce() {
    const owner = this.user?.id;
    const stillOwner = () => this.user?.id === owner && Store.owner === owner;
    if (!owner || !stillOwner()) return false;
    this.setStatus('syncing');
    try {
      const table = () => client.from('libraries');
      for (let i = 0; i < MAX_TRIES; i++) {
        const { data: row, error } = await table()
          .select('data, version').eq('user_id', owner).maybeSingle();
        if (error) throw error;
        if (!stillOwner()) return false;
        // Données inattendues : on s'arrête, sinon elles passeraient pour des suppressions.
        if (row && !isLibrary(row.data)) throw new Error('Bibliothèque en ligne illisible');

        const local = cleanLibrary(Store.state);
        const remote = cleanLibrary(row?.data);
        // Rien en ligne : on envoie tout, sans y voir une suppression.
        const merged = mergeLibrary(row ? Store.base : emptyLibrary(), local, remote);

        if (!row || !same(merged, remote)) {
          const values = { data: merged, updated_at: new Date().toISOString() };
          const { data: written, error: writeError } = row
            ? await table().update({ ...values, version: row.version + 1 })
              .eq('user_id', owner).eq('version', row.version).select('version')
            : await table().insert({ ...values, user_id: owner, version: 1 }).select('version');
          if (writeError && writeError.code !== '23505') throw writeError;
          // Un autre appareil a enregistré entre-temps : on recommence avec sa version.
          if (writeError || !written.length) continue;
        }

        if (!stillOwner()) return false;
        if (Store.applySync(local, merged)) emit('mm-library-updated');
        if (Store.hasUnsyncedChanges()) again = true;
        this.setStatus('synced');
        return true;
      }
      throw new Error('Trop de modifications en même temps');
    } catch {
      if (stillOwner()) this.setStatus('error');
      return false;
    }
  },

  // Clé YouTube du compte : une demande à la fois. Renvoie true si elle est à jour en ligne.
  syncKey() {
    keyQueue = keyQueue.then(() => this.syncKeyOnce()).catch(() => false);
    return keyQueue;
  },

  async syncKeyOnce() {
    const owner = this.user?.id;
    const stillOwner = () => this.user?.id === owner && Store.owner === owner;
    if (!client || !owner || !stillOwner()) return false;
    const table = () => client.from('user_settings');

    if (!Keys.isPending(owner)) {
      const { data: row, error } = await table()
        .select('youtube_key').eq('user_id', owner).maybeSingle();
      if (error || !stillOwner()) return false;
      // La clé a pu être changée ici pendant la lecture : dans ce cas, on l'envoie.
      if (!Keys.isPending(owner)) {
        const changed = row
          ? Keys.receive(owner, row.youtube_key || '')
          : Keys.adoptGuestKey(owner);
        if (changed) emit('mm-key-changed');
        if (row || !changed) return true;
      }
    }

    const key = Keys.get(owner);
    const { error } = await table().upsert({
      user_id: owner,
      youtube_key: key || null,
      updated_at: new Date().toISOString()
    });
    if (error) return false;
    if (Keys.get(owner) !== key) return this.syncKeyOnce(); // changée pendant l'envoi
    Keys.clearPending(owner);
    return true;
  }
};

window.addEventListener('mm-change', () => Cloud.schedule());

async function resume() {
  await Cloud.start();
  Cloud.sync();
  Cloud.syncKey();
}
window.addEventListener('online', resume);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') resume();
  else if (Store.hasUnsyncedChanges()) Cloud.sync(); // avant d'ouvrir YouTube
});
