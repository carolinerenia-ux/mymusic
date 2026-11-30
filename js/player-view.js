// Place la vidéo YouTube sans jamais la déplacer dans la page : la déplacer
// rechargerait le lecteur et couperait la musique. Voir css/player.css.

import { Player } from './player.js';

const host = document.getElementById('videoHost');
const fullPlayer = document.getElementById('fullPlayerModal');
const slot = document.getElementById('fullCoverImg').parentElement;
const modals = [...document.querySelectorAll('.app-modal')];
const isOpen = (el) => !el.classList.contains('hidden');

function currentMode() {
  if (!Player.active) return '';
  if (modals.some(isOpen)) return 'modal';
  return isOpen(fullPlayer) ? 'full' : 'dock';
}

export function placeVideo() {
  const mode = currentMode();
  if (mode) document.body.dataset.video = mode;
  else delete document.body.dataset.video;

  host.removeAttribute('style');
  if (mode !== 'full') return;
  const box = slot.getBoundingClientRect();
  for (const side of ['left', 'top', 'width', 'height']) host.style[side] = `${box[side]}px`;
}

const watcher = new MutationObserver(placeVideo);
for (const el of [fullPlayer, ...modals]) {
  watcher.observe(el, { attributes: true, attributeFilter: ['class'] });
}
new ResizeObserver(placeVideo).observe(slot);
fullPlayer.addEventListener('scroll', placeVideo, { passive: true });
window.addEventListener('resize', placeVideo);
