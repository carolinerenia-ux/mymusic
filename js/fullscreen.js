// Plein écran sans installation : cache les barres du navigateur.
// Un navigateur ne l'accepte qu'après un appui. Une fois activé, il revient donc
// au premier appui quand on ouvre MyMusic ou qu'on y revient.

const STORAGE = 'mm_fullscreen'; // réglage de cet appareil
const root = document.documentElement;

let enabled = localStorage.getItem(STORAGE) === '1';
let waiting = enabled; // au prochain appui, on passe en plein écran

function save(value) {
  enabled = value;
  waiting = false;
  try {
    if (value) localStorage.setItem(STORAGE, '1');
    else localStorage.removeItem(STORAGE);
  } catch { /* stockage plein : le réglage ne sera pas gardé */ }
}

export const Fullscreen = {
  // Non disponible pour une page web sur iPhone : le bouton reste caché.
  supported: Boolean(root.requestFullscreen && document.fullscreenEnabled),

  get enabled() {
    return enabled;
  },

  // Renvoie false si le navigateur refuse.
  async toggle() {
    if (enabled) {
      save(false);
      if (document.fullscreenElement === root) await document.exitFullscreen().catch(() => {});
      return true;
    }
    try {
      await root.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      return false;
    }
    save(true);
    return true;
  }
};

if (Fullscreen.supported) {
  document.addEventListener('click', (event) => {
    if (!waiting || document.fullscreenElement) return;
    // Pas pendant un choix de fichier, une saisie, un lien ou le réglage lui-même.
    if (event.target.closest('a, label, input, [data-action="toggleFullscreen"]')) return;
    waiting = false;
    root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  });

  // Après le bouton Retour, on n'y revient pas tout de suite : seulement quand on
  // quitte MyMusic puis qu'on y revient.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') waiting = enabled;
  });
}
