/**
 * Flow layout: a tidy tree over the breadth-first spanning tree of the screen
 * graph. App navigation is mostly a tree (tabs → pushed screens → modals) with
 * a few cross links, so this keeps related screens together and reads in the
 * order a user would travel.
 *
 * Direction follows the device: portrait screens grow the tree downward with
 * siblings side by side, landscape screens grow it to the right with siblings
 * stacked — either way the diagram ends up roughly as wide as a monitor.
 *
 * Pure function: no DOM. Used by the viewer and unit-tested in Node.
 *
 * @param {{screens: {id: string}[], edges: {from: string, to: string}[], navigation: {items: {screen: string}[]}, entry: string | null}} design
 * @param {{width: number, height: number}} box   outer size of one node
 * @param {{x: number, y: number}} gap            space between nodes
 * @param {'down' | 'right'} [dir]
 */
export function layoutDesign(design, box, gap, dir = box.height >= box.width ? 'down' : 'right') {
  const ids = design.screens.map((s) => s.id);
  const idSet = new Set(ids);
  const nav = design.navigation.items.map((i) => i.screen).filter((id) => idSet.has(id));
  const navSet = new Set(nav);

  /** @type {Map<string, string[]>} */
  const out = new Map(ids.map((id) => [id, []]));
  for (const e of design.edges) {
    if (idSet.has(e.from) && idSet.has(e.to) && e.from !== e.to && !out.get(e.from).includes(e.to)) out.get(e.from).push(e.to);
  }

  /** @type {Map<string, number>} */
  const depth = new Map();
  /** @type {Map<string, string | null>} */
  const parent = new Map();
  /** @type {Map<string, string[]>} */
  const children = new Map(ids.map((id) => [id, []]));
  /** @type {string[]} */
  const roots = [];
  /** @type {string[]} */
  const queue = [];

  const visit = (id, p, d) => {
    depth.set(id, d);
    parent.set(id, p);
    if (p == null) roots.push(id);
    else children.get(p).push(id);
    queue.push(id);
  };
  // every navigation item sits in the same column, under the same parent
  const visitNavGroup = (p, d) => {
    for (const id of nav) if (!depth.has(id)) visit(id, p, d);
  };
  const drain = () => {
    while (queue.length) {
      const cur = queue.shift();
      const d = depth.get(cur);
      for (const to of out.get(cur)) {
        if (depth.has(to)) continue;
        if (navSet.has(to)) visitNavGroup(cur, d + 1);
        else visit(to, cur, d + 1);
      }
    }
  };

  const entry = design.entry && idSet.has(design.entry) ? design.entry : null;
  if (entry && !navSet.has(entry)) visit(entry, null, 0);
  else if (nav.length) visitNavGroup(null, 0);
  else if (ids.length) visit(entry ?? ids[0], null, 0);
  drain();
  // navigation items the entry never reaches still belong on the map
  if (nav.some((id) => !depth.has(id))) {
    visitNavGroup(null, 0);
    drain();
  }

  // `main` is the axis siblings spread along, `cross` the axis depth grows along
  const mainSize = dir === 'down' ? box.width + gap.x : box.height + gap.y;
  const crossSize = dir === 'down' ? box.height + gap.y : box.width + gap.x;
  const at = (main, cross) => (dir === 'down' ? { x: main, y: cross } : { x: cross, y: main });

  /** @type {Map<string, {x: number, y: number, depth: number, parent: string | null, orphan: boolean}>} */
  const nodes = new Map();
  /** @type {Map<string, number>} */
  const mainPos = new Map();
  let cursor = 0;
  const place = (id) => {
    const kids = children.get(id);
    let m;
    if (kids.length === 0) {
      m = cursor;
      cursor += mainSize;
    } else {
      for (const k of kids) place(k);
      m = (mainPos.get(kids[0]) + mainPos.get(kids[kids.length - 1])) / 2;
    }
    mainPos.set(id, m);
    nodes.set(id, { ...at(m, depth.get(id) * crossSize), depth: depth.get(id), parent: parent.get(id) ?? null, orphan: false });
  };
  for (const r of roots) place(r);

  // screens nothing leads to: a separate band after the tree, so they are visible but clearly detached
  const orphans = ids.filter((id) => !nodes.has(id));
  if (orphans.length) {
    const maxDepth = Math.max(-1, ...[...nodes.values()].map((n) => n.depth));
    const cross = (maxDepth + 1) * crossSize + (nodes.size ? (dir === 'down' ? gap.y : gap.x) * 0.5 : 0);
    orphans.forEach((id, i) => nodes.set(id, { ...at(i * mainSize, cross), depth: -1, parent: null, orphan: true }));
  }

  let maxX = 0;
  let maxY = 0;
  for (const n of nodes.values()) {
    maxX = Math.max(maxX, n.x + box.width);
    maxY = Math.max(maxY, n.y + box.height);
  }
  return {
    dir,
    nodes,
    nav: nav.filter((id) => nodes.has(id) && !nodes.get(id).orphan),
    orphans,
    bounds: { x: 0, y: 0, width: maxX, height: maxY },
  };
}
