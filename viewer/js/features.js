/**
 * What the comparison knows about features across the designs. No DOM in
 * here: the table and the board both read it, and so do the tests.
 */

/** The designs that could be read: the current app first, then the proposals. */
export const loaded = (data) => data.designs.filter((d) => d.loaded !== false);

/**
 * Every feature the comparison has a row for, in the order of its rows: the
 * app's own, group by group, then the ones proposals add.
 * `added` names the proposals that bring a feature the app does not have.
 * @returns {{id: string, name: string, description?: string, notes?: string, group?: string, importance?: string, kind?: string, sources?: any[], added?: string[]}[]}
 */
export function featureRows(data) {
  const groups = new Map();
  for (const f of data.features) {
    const g = f.group || '';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(f);
  }
  const added = new Map();
  for (const d of loaded(data)) {
    for (const a of d.added) {
      if (!added.has(a.id)) added.set(a.id, { id: a.id, name: a.name, description: a.description, added: [] });
      added.get(a.id).added.push(d.id);
    }
  }
  return [...[...groups.values()].flat(), ...added.values()];
}

/** Taps from launch to a feature in one design; null when the design does not have it, or has no way in. */
export function tapsTo(design, id) {
  const known = design.metrics.taps[id];
  if (known !== undefined) return known;
  // a feature a proposal adds is not in the app's list, so nothing counted its taps
  const depths = (design.featureMap[id] ?? []).map((sid) => design.screens.find((s) => s.id === sid)?.depth).filter((d) => d != null);
  return depths.length ? Math.min(...depths) : null;
}
