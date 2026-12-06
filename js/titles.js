// Sépare le titre et l'artiste d'une vidéo YouTube, pour l'affichage et Mon Flow.
// Exemple : "London Grammar - Strong (Official Video)" -> Strong / London Grammar.
// Les infos d'origine ne sont jamais modifiées.

export const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// Mentions inutiles à l'écran, et mentions qui changent vraiment le morceau.
const NOISE = /\b(official|officiel|officielle|clip|music video|video|vid[ée]o|audio|lyrics?|paroles|visuali[sz]er|hd|hq|4k|uhd|mv|m\/v)\b/i;
const KEEP = /\b(remix|live|acoustic|acoustique|version|edit|cover|instrumental|feat|ft|sped|slowed|session|mix|prod)\b/i;
const isNoise = (text) => NOISE.test(text) && !KEEP.test(text);

// Après un tiret, ces mots décrivent une version du titre, pas un autre titre.
const VERSION = /^(live|remix|acoustic|acoustique|version|edit|official|officiel|clip|audio|lyrics?|paroles|session|part|pt|radio|extended|instrumental)\b/i;

export function cleanTitle(title) {
  const clean = title
    .replace(/[([]([^()[\]]*)[)\]]/g, (all, inside) => (isNoise(inside) ? ' ' : all))
    .replace(/\s*[|•]\s*([^|•]*)$/, (all, end) => (isNoise(end) ? '' : all))
    .replace(/\s+[-–—]?\s*(official\s+((music|lyrics?)\s+)?(video|audio|visuali[sz]er)|clip\s+officiel|audio\s+officiel)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—|]+|[\s\-–—|]+$/g, '')
    .replace(/^["“«]\s*([^"“”«»]+?)\s*["”»]$/, '$1');
  return clean || title;
}

export function cleanChannel(channel) {
  const name = channel.replace(/ - Topic$/, '').trim();
  const vevo = name.match(/^(.+?)\s*vevo$/i);
  if (vevo) return /\s/.test(vevo[1]) ? vevo[1] : vevo[1].replace(/([a-zà-ÿ])([A-Z])/g, '$1 $2');
  return name.replace(/\s+(official|officiel)$/i, '');
}

export function splitTitle({ title, artist }) {
  const channel = cleanChannel(artist);
  const whole = { title: cleanTitle(title), artist: channel };
  const parts = title.match(/^(.+?)\s*[-–—]\s+(.+)$/);
  if (!parts) return whole;

  const left = cleanTitle(parts[1]);
  const right = cleanTitle(parts[2]);
  const [l, r, c] = [norm(left), norm(right), norm(channel)];
  if (!l || !r) return whole;
  const artistFirst = { title: right, artist: left };
  if (c.length >= 2 && (l.includes(c) || (l.length >= 3 && c.includes(l)))) return artistFirst;
  if (r === c) return { title: left, artist: right }; // "Titre - Artiste"
  if (VERSION.test(parts[2].trim())) return whole;    // "Titre - Live at..."
  return artistFirst;                                 // chaîne d'un label, par exemple
}

// Artiste principal, sans les invités. Garde les noms comme "Simon & Garfunkel".
export function mainArtist(track) {
  const { artist } = splitTitle(track);
  if (norm(artist) === norm(cleanChannel(track.artist))) return artist;
  return artist.split(/\s*(?:,|\s&\s|\sx\s|\s\(?(?:feat|ft)\.?\s)\s*/i)[0].trim() || artist;
}

// Nom du morceau seul, pour reconnaître le même titre (clip, audio, paroles...).
export const songKey = (track) => norm(splitTitle(track).title
  .replace(/[([][^()[\]]*[)\]]/g, '')
  .replace(/\s(?:feat|ft)\.?\s.*$/i, ''));
