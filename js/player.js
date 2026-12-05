// Lecteur : file d'écoute et lecteur officiel YouTube (IFrame Player API).
// Règles YouTube : la vidéo reste visible pendant la lecture (200 x 200 px
// minimum), sans rien devant. Le son n'est jamais séparé de la vidéo.

const API_URL = 'https://www.youtube.com/iframe_api';
const API_TIMEOUT = 10000;
const SLOW_TIME = 8000;  // au-delà, on prévient que le titre tarde à démarrer
const KEEP_PLAYED = 10; // titres déjà écoutés gardés quand la file s'allonge
const ENDED = 0;
const PLAYING = 1;
const PAUSED = 2;
const BUFFERING = 3;

let apiPromise = null;
let widget = null;
let ready = false;
let wanted = null;   // titre demandé ; null si la vidéo est fermée
let loaded = null;   // titre chargé dans le lecteur YouTube
let startAt = 0;     // position de départ du titre demandé, en secondes
let failures = 0;
let ticker;
let slowTimer;

const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

export function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function loadApi() {
  apiPromise ||= new Promise((resolve, reject) => {
    const fail = () => {
      apiPromise = null;
      reject(new Error('Le lecteur YouTube ne répond pas. Vérifie ta connexion.'));
    };
    const timer = setTimeout(fail, API_TIMEOUT);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer);
      resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = API_URL;
    script.onerror = () => {
      clearTimeout(timer);
      script.remove();
      fail();
    };
    document.head.append(script);
  });
  return apiPromise;
}

export const Player = {
  source: [],       // ordre d'origine
  queue: [],        // ordre d'écoute
  index: 0,
  shuffle: false,
  repeat: false,
  flow: false,      // Mon Flow : la file s'allonge pendant l'écoute
  active: false,    // la vidéo est affichée
  playing: false,
  loading: false,   // titre demandé, pas encore lancé
  time: 0,
  duration: 0,
  resume: null,     // { id, time } : position à reprendre au prochain appui sur lecture

  // Charge le lecteur à l'avance pour qu'il démarre plus vite au premier appui.
  preload() {
    loadApi().catch(() => {});
  },

  get currentId() {
    return this.queue[this.index] || null;
  },

  // ---------------------------------------------------------------- File
  setQueue(ids, startId = ids[0]) {
    this.resume = null;
    this.flow = false;
    this.source = [...new Set(ids)];
    this.arrange(this.source.includes(startId) ? startId : this.source[0]);
    if (!this.active) this.resetTime();
  },

  // Remet la dernière écoute en place, sans lancer la lecture (session.js).
  restore({ source, queue, index, shuffle, repeat, flow, time, duration }) {
    Object.assign(this, { source, queue, index, shuffle, repeat, flow, time, duration });
    this.resume = { id: this.currentId, time };
  },

  // Derniers titres écoutés, titre en cours et suite de la file.
  nearby() {
    return this.queue.slice(Math.max(0, this.index - KEEP_PLAYED));
  },

  // Ajoute des titres à la fin sans couper la lecture. Renvoie le nombre ajouté.
  extend(ids) {
    const current = this.currentId;
    const kept = this.nearby();
    const fresh = [...new Set(ids)].filter((id) => !kept.includes(id));
    if (!fresh.length) return 0;
    this.queue = [...kept, ...fresh];
    this.source = [...this.queue];
    this.index = Math.max(0, this.queue.indexOf(current));
    return fresh.length;
  },

  arrange(currentId) {
    this.queue = this.shuffle && currentId
      ? [currentId, ...shuffled(this.source.filter((id) => id !== currentId))]
      : [...this.source];
    this.index = Math.max(0, this.queue.indexOf(currentId));
  },

  toggleShuffle() {
    this.shuffle = !this.shuffle;
    this.arrange(this.currentId);
  },

  resetTime() {
    this.time = 0;
    this.duration = 0;
  },

  // ---------------------------------------------------------------- Lecture
  start() {
    const id = this.currentId;
    if (!id) return;
    wanted = id;
    this.active = true;
    startAt = this.resume?.id === id ? this.resume.time : 0;
    this.resume = null;
    this.resetTime();
    this.time = startAt;
    this.setPlaying(false);
    this.setLoading(true);
    emit('mm-track', id); // affiche la vidéo avant de lancer la lecture
    if (ready) this.load();
    else if (!widget) this.create();
  },

  load() {
    loaded = wanted;
    widget.loadVideoById({ videoId: wanted, startSeconds: startAt });
  },

  async create() {
    let YT;
    try {
      YT = await loadApi();
    } catch (err) {
      this.close();
      emit('mm-player-message', err.message);
      return;
    }
    if (widget || !wanted) return; // déjà créé, ou vidéo fermée entre-temps
    loaded = wanted;
    widget = new YT.Player('videoFrame', {
      width: '100%',
      height: '100%',
      videoId: wanted,
      playerVars: {
        autoplay: 1,
        playsinline: 1,
        rel: 0,
        hl: 'fr',
        start: Math.floor(startAt),
        origin: window.location.origin
      },
      events: {
        onReady: () => {
          ready = true;
          if (!wanted) widget.stopVideo();
          else if (wanted !== loaded) this.load();
          else widget.playVideo();
        },
        onStateChange: ({ data }) => this.onState(data),
        onError: ({ data }) => this.onError(data),
        onAutoplayBlocked: () => {
          this.setPlaying(false);
          this.setLoading(false);
          emit('mm-player-message', 'Touche la vidéo pour lancer la lecture');
        }
      }
    });
  },

  onState(state) {
    if (!wanted) {
      if (state === PLAYING || state === BUFFERING) widget.stopVideo();
      return;
    }
    if (wanted !== loaded) return; // un autre titre est en cours de chargement
    if (state === PLAYING) {
      failures = 0;
      this.setLoading(false);
      this.setPlaying(true);
      this.tick();
    } else if (state === PAUSED) {
      this.setLoading(false);
      this.setPlaying(false);
      this.tick();
    } else if (state === ENDED && this.playing) {
      this.onEnded();
    }
  },

  onEnded() {
    if (this.repeat) {
      widget.seekTo(0, true);
      widget.playVideo();
    } else if (this.index < this.queue.length - 1) {
      this.index += 1;
      this.start();
    } else {
      this.setPlaying(false);
    }
  },

  onError(code) {
    if (!wanted) return;
    this.setPlaying(false);
    this.setLoading(false);
    if (code === 153) {
      emit('mm-player-message', 'YouTube refuse la lecture depuis cette adresse');
      return;
    }
    failures += 1;
    const canSkip = failures < this.queue.length && this.index < this.queue.length - 1;
    emit('mm-player-message', canSkip
      ? 'Titre bloqué par YouTube : titre suivant'
      : 'Titre bloqué par YouTube : essaie son clip officiel');
    if (canSkip) {
      this.index += 1;
      this.start();
    }
  },

  setPlaying(playing) {
    clearInterval(ticker);
    if (playing) ticker = setInterval(() => this.tick(), 500);
    if (this.playing === playing) return;
    this.playing = playing;
    emit('mm-player-state');
  },

  // Pendant le chargement : roue sur le titre et les boutons lecture.
  // Après SLOW_TIME sans démarrer, un message explique quoi faire.
  setLoading(loading) {
    clearTimeout(slowTimer);
    if (loading) {
      slowTimer = setTimeout(() => {
        if (this.loading) emit('mm-player-message', 'Le titre tarde à démarrer : vérifie ta connexion, ou touche la vidéo');
      }, SLOW_TIME);
    }
    if (this.loading === loading) return;
    this.loading = loading;
    emit('mm-player-state');
  },

  tick() {
    if (!ready || !wanted || wanted !== loaded) return;
    this.time = widget.getCurrentTime() || 0;
    this.duration = widget.getDuration() || 0;
    emit('mm-player-time');
  },

  // ---------------------------------------------------------------- Boutons
  toggle() {
    if (!this.active || wanted !== this.currentId) this.start();
    else if (!ready) return;
    else if (this.playing) widget.pauseVideo();
    else widget.playVideo();
  },

  next() {
    if (!this.queue.length) return;
    this.index = (this.index + 1) % this.queue.length;
    this.start();
  },

  previous() {
    if (!this.queue.length) return;
    if (this.active && this.time > 4) {
      this.seek(0);
      return;
    }
    this.index = (this.index - 1 + this.queue.length) % this.queue.length;
    this.start();
  },

  seek(seconds) {
    if (!ready || !this.active) return;
    widget.seekTo(seconds, true);
    this.time = seconds;
    emit('mm-player-time');
  },

  // Ferme la vidéo : la lecture s'arrête toujours en même temps.
  close() {
    wanted = null;
    this.active = false;
    this.resetTime();
    if (ready) widget.stopVideo();
    this.setPlaying(false);
    this.setLoading(false);
    emit('mm-player-closed');
  }
};
