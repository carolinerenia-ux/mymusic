// File d'écoute. MyMusic ne lit aucun son : la file s'ouvre sur YouTube,
// qui gère la lecture et l'enchaînement des titres.

export const MAX_QUEUE = 50;

export function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function youtubeUrl(ids) {
  if (ids.length === 1) return `https://www.youtube.com/watch?v=${ids[0]}`;
  return `https://www.youtube.com/watch_videos?video_ids=${ids.slice(0, MAX_QUEUE).join(',')}`;
}

export const Player = {
  queue: [],
  index: 0,
  shuffle: false,

  get currentId() {
    return this.queue[this.index] || null;
  },

  setQueue(ids, startId = ids[0]) {
    this.queue = [...new Set(ids)];
    this.index = Math.max(0, this.queue.indexOf(startId));
  },

  select(index) {
    if (this.queue.length) this.index = (index + this.queue.length) % this.queue.length;
  },

  // Titre choisi en premier, puis la suite, puis le début de la liste.
  listeningOrder() {
    const after = [...this.queue.slice(this.index + 1), ...this.queue.slice(0, this.index)];
    const order = [this.currentId, ...(this.shuffle ? shuffled(after) : after)];
    return order.filter(Boolean).slice(0, MAX_QUEUE);
  },

  // À appeler directement après un appui, sinon le navigateur bloque l'ouverture.
  open() {
    const ids = this.listeningOrder();
    if (!ids.length) return 0;
    const link = document.createElement('a');
    link.href = youtubeUrl(ids);
    link.target = '_blank';
    link.rel = 'noopener';
    link.click();
    return ids.length;
  }
};
