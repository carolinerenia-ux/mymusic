// Genres affichés dans l'onglet Recherche, dans cet ordre.
// Pour en ajouter un, copie une ligne et change ses valeurs.
// query = texte cherché sur YouTube, différent pour chaque genre.

export const GENRES = [
  { label: 'Rap / Hip-Hop', query: 'rap français', gradient: 'from-purple-600 via-indigo-700 to-slate-900', tag: 'Urban & Trap' },
  { label: 'Pop', query: 'pop hits', gradient: 'from-pink-500 via-rose-600 to-purple-900', tag: 'Hits & Mélodies' },
  { label: 'Afrobeats', query: 'afrobeats', gradient: 'from-amber-500 via-orange-600 to-red-900', tag: 'Vibes & Groove' },
  { label: 'R&B / Soul', query: 'r&b soul', gradient: 'from-fuchsia-600 via-purple-700 to-zinc-900', tag: 'Slow & Smooth' },
  { label: 'Électro', query: 'musique électro house', gradient: 'from-cyan-500 via-blue-600 to-indigo-950', tag: 'House & Synth' },
  { label: 'Dancehall / Caribéen', query: 'dancehall shatta zouk', gradient: 'from-emerald-500 via-teal-600 to-cyan-950', tag: 'Zouk & Shatta' },

  // Urbain, Caraïbes et Afrique
  { label: 'Rap US', query: 'rap us hip hop américain', gradient: 'from-red-600 via-rose-800 to-slate-950', tag: 'Hip-Hop américain' },
  { label: 'Drill', query: 'drill rap', gradient: 'from-slate-500 via-slate-700 to-purple-950', tag: 'Basses & Énergie' },
  { label: 'Zouk', query: 'zouk love', gradient: 'from-rose-500 via-pink-700 to-indigo-950', tag: 'Antilles & Love' },
  { label: 'Kompa', query: 'kompa haïtien', gradient: 'from-blue-500 via-indigo-700 to-red-950', tag: 'Haïti & Danse' },
  { label: 'Shatta', query: 'shatta martinique', gradient: 'from-lime-500 via-emerald-700 to-slate-950', tag: 'Martinique & Club' },
  { label: 'Reggae', query: 'reggae', gradient: 'from-green-500 via-yellow-700 to-red-900', tag: 'Roots & Culture' },
  { label: 'Reggaeton', query: 'reggaeton', gradient: 'from-orange-500 via-pink-700 to-purple-950', tag: 'Perreo & Club' },
  { label: 'Latino', query: 'musique latino salsa bachata', gradient: 'from-yellow-500 via-red-600 to-rose-950', tag: 'Salsa & Bachata' },
  { label: 'Amapiano', query: 'amapiano', gradient: 'from-teal-400 via-green-700 to-yellow-950', tag: 'Afrique du Sud' },
  { label: 'Musique africaine', query: 'musique africaine coupé décalé rumba', gradient: 'from-yellow-600 via-orange-700 to-green-950', tag: 'Rumba & Coupé-décalé' },
  { label: 'Musique arabe / Raï', query: 'musique arabe raï', gradient: 'from-teal-500 via-cyan-800 to-amber-950', tag: 'Raï & Orient' },

  // Chanson, soirée et détente
  { label: 'Chanson française', query: 'chanson française', gradient: 'from-blue-600 via-violet-700 to-rose-900', tag: 'Textes & Voix' },
  { label: 'Dance', query: 'dance music hits', gradient: 'from-fuchsia-500 via-violet-700 to-blue-950', tag: 'Club & Fête' },
  { label: 'Techno', query: 'techno', gradient: 'from-zinc-500 via-zinc-800 to-cyan-950', tag: 'Rave & Nuit' },
  { label: 'Funk / Disco', query: 'funk disco', gradient: 'from-amber-400 via-fuchsia-700 to-purple-950', tag: 'Groove & Paillettes' },
  { label: 'Chill / Lo-fi', query: 'chill lofi', gradient: 'from-sky-400 via-indigo-600 to-slate-900', tag: 'Calme & Détente' },

  // Rock, classiques et acoustique
  { label: 'Rock', query: 'rock music', gradient: 'from-red-500 via-red-800 to-zinc-950', tag: 'Guitares & Scène' },
  { label: 'Alternative / Indé', query: 'indie alternative music', gradient: 'from-violet-500 via-slate-700 to-teal-950', tag: 'Indé & Découverte' },
  { label: 'Metal', query: 'metal music', gradient: 'from-zinc-600 via-neutral-800 to-red-950', tag: 'Riffs & Puissance' },
  { label: 'Jazz', query: 'jazz music', gradient: 'from-amber-600 via-yellow-800 to-slate-950', tag: 'Swing & Cuivres' },
  { label: 'Blues', query: 'blues music', gradient: 'from-blue-500 via-blue-800 to-slate-950', tag: 'Guitare & Émotion' },
  { label: 'Classique', query: 'musique classique', gradient: 'from-stone-500 via-amber-800 to-stone-950', tag: 'Piano & Orchestre' },
  { label: 'Country', query: 'country music', gradient: 'from-orange-500 via-amber-800 to-stone-950', tag: 'Guitare & Route' },
  { label: 'Folk', query: 'folk music', gradient: 'from-lime-600 via-green-800 to-stone-950', tag: 'Acoustique & Nature' },
  { label: 'Gospel', query: 'gospel chrétien', gradient: 'from-yellow-400 via-amber-700 to-purple-950', tag: 'Chœurs & Louange' },

  // Musiques du monde et autres univers
  { label: 'Musique asiatique', query: 'k-pop j-pop', gradient: 'from-pink-400 via-fuchsia-600 to-indigo-950', tag: 'K-Pop & J-Pop' },
  { label: 'Musique brésilienne', query: 'musique brésilienne samba funk brasil', gradient: 'from-green-500 via-emerald-700 to-blue-950', tag: 'Samba & Baile Funk' },
  { label: 'Musique indienne', query: 'bollywood music', gradient: 'from-orange-400 via-rose-700 to-emerald-950', tag: 'Bollywood & Tradition' },
  { label: 'Films / Jeux vidéo', query: 'bande originale film jeu vidéo', gradient: 'from-indigo-500 via-slate-800 to-black', tag: 'Bandes originales' },
  { label: 'Jeunesse', query: 'chansons pour enfants', gradient: 'from-sky-400 via-violet-500 to-pink-800', tag: 'Enfants & Comptines' }
];
