// Format de la bibliothèque et fusion entre appareils (sans accès au navigateur).

export const RECENT_MAX = 100; // identifiants seulement (synchronisés)

export const isVideoId = (id) => typeof id === 'string' && /^[\w-]{11}$/.test(id);

const cleanIds = (ids) => (Array.isArray(ids) ? [...new Set(ids.filter(isVideoId))] : []);

// Toujours les mêmes champs, dans le même ordre : on peut donc comparer deux bibliothèques.
export function cleanLibrary(data) {
  const playlists = new Map();
  for (const p of Array.isArray(data?.playlists) ? data.playlists : []) {
    if (!p || typeof p.name !== 'string') continue;
    const id = typeof p.id === 'string' && p.id ? p.id.slice(0, 80) : `pl_import_${playlists.size}`;
    if (!playlists.has(id)) {
      playlists.set(id, { id, name: p.name.slice(0, 80), trackIds: cleanIds(p.trackIds) });
    }
  }
  return {
    likedIds: cleanIds(data?.likedIds),
    recentIds: cleanIds(data?.recentIds).slice(0, RECENT_MAX),
    playlists: [...playlists.values()]
  };
}

export const emptyLibrary = () => cleanLibrary({});

export const isLibrary = (data) => Boolean(data)
  && [data.likedIds, data.recentIds, data.playlists].every(Array.isArray);

export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// base = dernière version commune. Un titre absent d'un côté alors qu'il était
// dans la base a été supprimé ; un titre absent de la base a été ajouté.
function mergeIds(base, local, remote, newestFirst) {
  const inBase = new Set(base);
  const inLocal = new Set(local);
  const inRemote = new Set(remote);
  const keep = (id) => !inBase.has(id) || (inLocal.has(id) && inRemote.has(id));
  const [main, other] = same(base, local) ? [remote, local] : [local, remote];
  const inMain = new Set(main);
  const kept = main.filter(keep);
  const added = other.filter((id) => !inMain.has(id) && keep(id));
  return newestFirst ? [...added, ...kept] : [...kept, ...added];
}

function mergePlaylists(base, local, remote) {
  const index = (list) => new Map(list.map((p) => [p.id, p]));
  const [b, l, r] = [index(base), index(local), index(remote)];
  const order = mergeIds([], [...l.keys()], [...r.keys()], true);
  return order.map((id) => {
    const [pb, pl, pr] = [b.get(id), l.get(id), r.get(id)];
    if (pl && pr) {
      return {
        id,
        name: pb && pl.name === pb.name ? pr.name : pl.name,
        trackIds: mergeIds(pb?.trackIds || [], pl.trackIds, pr.trackIds, false)
      };
    }
    // Supprimée d'un côté : on la garde seulement si l'autre côté l'a modifiée.
    const left = pl || pr;
    return pb && same(pb, left) ? null : left;
  }).filter(Boolean);
}

export function mergeLibrary(base, local, remote) {
  return cleanLibrary({
    likedIds: mergeIds(base.likedIds, local.likedIds, remote.likedIds, true),
    recentIds: mergeIds(base.recentIds, local.recentIds, remote.recentIds, true),
    playlists: mergePlaylists(base.playlists, local.playlists, remote.playlists)
  });
}
