# ROADMAP.md - Feuille de route MyMusic

## Vision du projet
- **Objectif :** une application musicale gratuite et privée pour deux personnes, avec une belle interface, leurs playlists et des découvertes.
- **Fonctionnement :** MyMusic gère la recherche, la bibliothèque et la lecture, sans quitter l'application. Elle utilise le lecteur officiel YouTube, dont la vidéo doit rester visible. Les pubs et l'écran verrouillé dépendent de YouTube et du navigateur, pas de MyMusic.
- **Architecture :** site léger sur **GitHub Pages**, recherche avec l'**API YouTube**, comptes et synchronisation avec **Supabase**.

## Phase 1 : Interface (terminée)
- Design d'origine dans `mymusic.html`, à ne pas modifier. `index.html` garde ses couleurs, ses écrans et ses composants.

- [x] Affichage adapté au téléphone, à la tablette et à l'ordinateur (`css/responsive.css`). Le mobile en portrait ne change pas.

## Phase 2 : Recherche et bibliothèque (code terminé)
- [x] Code séparé en modules dans `js/`.
- [x] Recherche et 36 genres musicaux (`js/genres.js`) avec l'API YouTube, résultats gardés 24 h.
- [x] Titre affiché en entier dans les listes, avec l'artiste en dessous.
- [x] Pages d'artistes : 1 recherche, ou 0 si elle date de moins de 24 h sur le même appareil.
- [x] Ajout d'un titre avec son lien YouTube, sans clé.
- [x] Favoris, playlists, historique et sauvegarde.
- [x] Lecture dans MyMusic : pause, avance, précédent, suivant, aléatoire, répétition et enchaînement automatique.
- [x] Confirmation avant de recharger ou quitter la page pendant la lecture (le raccourci Android recharge l'onglet).
- [x] Reprise après un rechargement : même chanson, même moment et même file, en touchant ▶.
- [x] Vidéo toujours visible : à la place de la pochette dans le grand lecteur, en petit pendant la navigation.
- [x] Versions « Artiste - Topic », souvent bloquées, retirées des recherches ; titres bloqués passés automatiquement.
- [ ] Vérifier le pays utilisé pour les recherches (`regionCode`, France pour l'instant).
- [ ] Tester la recherche avec une vraie clé YouTube.

## Phase 3 : Mon Flow (code terminé)
- [x] 30 titres à la fois : 10 % de coups de cœur et 90 % de découvertes. Avec moins de 3 coups de cœur, davantage de découvertes.
- [x] Le Flow s'allonge pendant l'écoute, avec des artistes plus variés.
- [x] Bouton « Je n'aime pas » : écarte le titre, puis l'artiste au bout de 2 fois.
- [x] Artistes similaires avec Wikidata et ListenBrainz, gratuits et sans compte.
- [x] Titres de la bibliothèque et découvertes déjà proposées sur l'appareil écartés.
- [x] Réserve de découvertes pour économiser les recherches YouTube.
- [x] Sans coup de cœur : tendances musicales.
- [ ] Vérifier la qualité des découvertes avec une vraie clé YouTube.

## Phase 4 : Comptes et synchronisation (code terminé)
- [x] Connexion avec e-mail et mot de passe dans la fenêtre Profil.
- [x] Une bibliothèque privée par compte, avec fusion des changements entre appareils.
- [x] Modifications hors connexion gardées sur l'appareil, puis envoyées.
- [x] Clé YouTube liée à chaque compte et retrouvée sur tous ses appareils (table privée `user_settings`).
- [x] Tests avec un faux serveur local.
- [x] Créer le projet Supabase et exécuter `supabase/schema.sql`.
- [x] Fermer les inscriptions.
- [x] Vérifier que les deux comptes peuvent se connecter.
- [ ] Vérifier la synchronisation entre deux appareils.
- [x] Remplir `js/config.js` avec l'adresse du projet et la clé « publishable ».
- [ ] Vérifier sur le vrai projet que chaque compte ne voit que sa bibliothèque.

## Phase 5 : Mise en ligne et téléphones (à faire)
- [x] Icône qui s'ouvre comme un raccourci vers le navigateur.
- [x] Plein écran facultatif, sans installation (non disponible sur iPhone).
- [ ] Tester le plein écran dans Brave sur Android, avec la lecture en arrière-plan.
- [x] Publié sur GitHub Pages : https://carolinerenia-ux.github.io/mymusic/
- [ ] Créer la clé YouTube, limitée à l'adresse du site et à YouTube Data API v3.
- [ ] Se connecter sur chaque appareil, et ajouter la clé YouTube une seule fois par compte.
- [ ] Tester sur iPhone et Android : raccourci vers Brave, lecture dans MyMusic, enchaînement des titres et écran verrouillé.

## À savoir
- Le quota par défaut est de 100 recherches YouTube par jour pour les deux comptes. Ouvrir un Flow déjà prêt n'utilise pas de recherche ; remplir la réserve en utilise jusqu'à 8 (32 par jour et par appareil au maximum).
- Un projet Supabase gratuit est mis en pause après une semaine sans activité. La bibliothèque reste alors utilisable sur les appareils où elle est déjà enregistrée, et se synchronise de nouveau quand le projet est relancé.
- YouTube peut bloquer la lecture d'un titre dans MyMusic, surtout les versions « Artiste - Topic ». Les clips officiels marchent mieux.
- Ne jamais publier la clé secrète Supabase, la clé YouTube, un mot de passe ou une sauvegarde.
