import { h, s, clamp } from './dom.js';
import { layoutDesign } from './layout.js';
import { t, tv } from './i18n.js';

const LABEL_H = 64;
/** Space between nodes. Portrait devices flow downward (rows), landscape ones to the right (columns). */
const GAPS = { down: { x: 150, y: 280 }, right: { x: 320, y: 110 } };
const EDGE_TYPES = ['push', 'sheet', 'cover', 'dialog', 'replace', 'auto', 'tab'];
const SPECIAL = new Set(['back', 'close', 'dismiss', 'external', 'none']);
/** How much of the diagram stays in the canvas when it is scrolled as far as it goes, in px. */
const KEEP_IN_SIGHT = 120;

/** Frame metrics per device frame type. */
function frameOf(device) {
  if (device.frame === 'phone') return { bezel: 12, top: 0 };
  if (device.frame === 'tablet') return { bezel: 16, top: 0 };
  return { bezel: 1, top: 38 };
}

/**
 * Pan/zoom canvas showing one design as a screen-flow diagram: live mockups in
 * device frames, joined by lines that start at the element you would tap.
 */
export class FlowView {
  /**
   * @param {{onSelect: (screenId: string | null) => void, src: (design: any, screen: any) => string}} hooks   `src` is the address of a rendered screen
   */
  constructor(hooks) {
    this.hooks = hooks;
    this.design = null;
    this.device = null;
    this.layout = null;
    /** @type {Map<string, {el: HTMLElement, iframe: HTMLIFrameElement | null, rev: string}>} */
    this.nodes = new Map();
    /** @type {Map<string, number>} measured y of the hotspot for edge "from→to", in device px */
    this.hotspots = new Map();
    this.selected = null;
    this.highlight = null; // {feature: string|null, screens: Set<string>}
    /** Where the diagram's origin is inside the canvas (x, y, in CSS px) and how large it is drawn (z). */
    this.view = { x: 0, y: 0, z: 0.4 };
    /** @type {number | null} the zoom that is on the page; null until the first one is applied */
    this.zoom = null;
    /** Room around the diagram in the scrolled area, and the scroll position this view put there. */
    this.pad = { x: 0, y: 0 };
    this.placed = { left: 0, top: 0 };
    this.spaceKey = '';
    this.autoFit = true;
    this.uid = `f${Math.random().toString(36).slice(2, 8)}`;

    this.edgeSvg = s('svg', { class: 'flow-edges' });
    this.nodeLayer = h('div', { class: 'flow-nodes' });
    this.labelLayer = h('div', { class: 'flow-labels' });
    this.world = h('div', { class: 'flow-world' }, this.edgeSvg, this.nodeLayer, this.labelLayer);
    // The diagram is panned by scrolling, like any page: the browser paints what is near the window, at the
    // size it has on screen, and moves it without asking the page. `space` is the scrolled area: the diagram
    // at its current zoom with almost a window's worth of room on every side, so it can be pushed nearly
    // out of sight but never lost.
    // (It used to be one layer moved with a transform and `will-change`. A browser keeps such a layer at the
    // largest size it was ever zoomed to: over half a gigabyte of tiles for 75 screens, dropped and painted
    // again while it moved. That was the flicker, and the panels losing their background.)
    this.space = h('div', { class: 'flow-space' }, this.world);
    this.scroller = h('div', { class: 'flow-scroll', tabIndex: -1 }, this.space);
    this.legend = h('div', { class: 'flow-legend' });
    this.zoomLabel = h('span', { class: 'flow-zoom-value' });
    this.el = h(
      'div',
      { class: 'flow', tabIndex: 0, attrs: { role: 'application', 'aria-label': 'Screen flow' } },
      this.scroller,
      this.legend,
      h(
        'div',
        { class: 'flow-controls' },
        h('button', { class: 'ctl', title: t('zoomOut'), attrs: { 'aria-label': t('zoomOut') }, onClick: () => this.zoomBy(1 / 1.3) }, '−'),
        this.zoomLabel,
        h('button', { class: 'ctl', title: t('zoomIn'), attrs: { 'aria-label': t('zoomIn') }, onClick: () => this.zoomBy(1.3) }, '+'),
        h('button', { class: 'ctl ctl-text', onClick: () => this.fit() }, t('fit')),
      ),
    );
    this.#bindInput();
    // also runs when the canvas is shown again after another design was: a hidden box forgets how far it was scrolled
    this.resizeObserver = new ResizeObserver(() => {
      if (this.autoFit) this.fit();
      else this.#place();
    });
    this.resizeObserver.observe(this.el);
  }

  destroy() {
    this.resizeObserver.disconnect();
    this.el.remove();
  }

  /** Outer size of one node (label + frame + screen). */
  get box() {
    const f = frameOf(this.device);
    return { width: this.device.width + f.bezel * 2, height: LABEL_H + f.top + this.device.height + f.bezel * 2 };
  }

  /** Top-left of the screen area inside a node, relative to the node. */
  get screenOffset() {
    const f = frameOf(this.device);
    return { x: f.bezel, y: LABEL_H + f.top + f.bezel };
  }

  /**
   * Render or update for new data. Existing iframes are kept unless their
   * screen's content hash changed.
   */
  update(design, device) {
    const first = this.design == null;
    const deviceChanged = this.device && (this.device.width !== device.width || this.device.height !== device.height || this.device.frame !== device.frame);
    this.design = design;
    this.device = device;
    if (deviceChanged) {
      for (const n of this.nodes.values()) n.el.remove();
      this.nodes.clear();
      this.hotspots.clear();
    }
    const before = [...this.nodes.keys()].join('|');
    const dir = device.height >= device.width ? 'down' : 'right';
    this.layout = layoutDesign(design, this.box, GAPS[dir], dir);
    this.el.dataset.dir = dir;

    const seen = new Set();
    for (const screen of design.screens) {
      seen.add(screen.id);
      const pos = this.layout.nodes.get(screen.id);
      let node = this.nodes.get(screen.id);
      if (!node) {
        node = this.#createNode(screen, !first);
        this.nodes.set(screen.id, node);
        this.nodeLayer.append(node.el);
      }
      this.#refreshNode(node, screen, pos);
    }
    for (const [id, node] of this.nodes) {
      if (!seen.has(id)) {
        node.el.remove();
        this.nodes.delete(id);
      }
    }
    for (const key of [...this.hotspots.keys()]) {
      const [from] = key.split('→');
      if (!seen.has(from)) this.hotspots.delete(key);
    }
    if (this.selected && !seen.has(this.selected)) this.selected = null;

    const b = this.layout.bounds;
    this.world.style.width = `${b.width}px`;
    this.world.style.height = `${b.height}px`;
    this.#renderLegend();
    this.route();
    this.#applyClasses();
    if (first || (this.autoFit && before !== [...this.nodes.keys()].join('|'))) this.fit();
    else this.#place(); // the diagram may have grown or shrunk
  }

  #createNode(screen, announce) {
    const f = frameOf(this.device);
    const title = h('span', { class: 'node-title' });
    const kind = h('span', { class: 'node-kind' });
    const flag = h('span', { class: 'node-flag' });
    const screenBox = h('div', { class: 'device-screen', style: { width: `${this.device.width}px`, height: `${this.device.height}px` } });
    const chrome = f.top ? h('div', { class: 'device-bar' }, h('i'), h('i'), h('i'), h('span', { class: 'device-bar-title' })) : null;
    const device = h('div', { class: `device frame-${this.device.frame} os-${this.device.os}` }, chrome, screenBox);
    const el = h('div', { class: ['node', announce && 'is-new'], dataset: { id: screen.id } }, h('div', { class: 'node-label' }, flag, title, kind), device);
    if (announce) setTimeout(() => el.classList.remove('is-new'), 2400);
    return { el, iframe: null, rev: '', title, kind, flag, screenBox, chrome };
  }

  #refreshNode(node, screen, pos) {
    node.el.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
    node.el.style.width = `${this.box.width}px`;
    node.title.textContent = screen.title;
    node.kind.textContent = screen.kind === 'screen' ? '' : tv('kind', screen.kind);
    node.kind.hidden = screen.kind === 'screen';
    const isEntry = this.design.entry === screen.id;
    node.flag.textContent = isEntry ? t('entry') : pos.orphan ? t('unreachable') : '';
    node.flag.hidden = !isEntry && !pos.orphan;
    node.el.classList.toggle('is-entry', isEntry);
    node.el.classList.toggle('is-orphan', pos.orphan);
    node.el.dataset.kind = screen.kind;
    if (node.chrome) node.chrome.querySelector('.device-bar-title').textContent = screen.title;

    if (node.rev !== screen.rev) {
      const changed = node.rev !== '';
      node.rev = screen.rev;
      const iframe = h('iframe', {
        class: 'device-frame',
        title: screen.title,
        tabIndex: -1,
        attrs: { scrolling: 'no', 'aria-hidden': 'true' },
        style: { width: `${this.device.width}px`, height: `${this.device.height}px` },
      });
      iframe.addEventListener('load', () => this.#measure(screen.id, iframe));
      iframe.src = this.hooks.src(this.design, screen);
      // swap only after the new document is ready, so updates do not flash white
      const old = node.iframe;
      node.iframe = iframe;
      if (old) {
        iframe.style.visibility = 'hidden';
        iframe.addEventListener('load', () => {
          iframe.style.visibility = '';
          old.remove();
        });
        node.screenBox.append(iframe);
        if (changed) {
          node.el.classList.add('is-new');
          setTimeout(() => node.el.classList.remove('is-new'), 2400);
        }
      } else node.screenBox.append(iframe);
    }
  }

  /** Read where the tappable elements are, so lines can start from them. */
  #measure(screenId, iframe) {
    let doc;
    try {
      doc = iframe.contentDocument;
    } catch {
      return;
    }
    if (!doc || this.nodes.get(screenId)?.iframe !== iframe) return;
    for (const key of [...this.hotspots.keys()]) if (key.startsWith(`${screenId}→`)) this.hotspots.delete(key);
    for (const el of doc.querySelectorAll('[data-goto]')) {
      const to = el.getAttribute('data-goto');
      if (!to || SPECIAL.has(to) || el.closest('.rd-tabs, .rd-topnav, .rd-sidenav')) continue;
      const key = `${screenId}→${to}`;
      if (this.hotspots.has(key)) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      this.hotspots.set(key, clamp(r.top + r.height / 2, 26, this.device.height - 26));
    }
    this.#applyHighlightIn(iframe);
    cancelAnimationFrame(this.routeTimer);
    this.routeTimer = requestAnimationFrame(() => this.route());
  }

  /** Draw every transition line, its label and its start marker. */
  route() {
    if (!this.layout) return;
    const { nodes, dir } = this.layout;
    const box = this.box;
    const off = this.screenOffset;
    const dev = this.device;
    const down = dir === 'down';
    const defs = s('defs');
    for (const type of EDGE_TYPES) {
      defs.append(s('marker', { id: `${this.uid}-${type}`, viewBox: '0 0 10 10', refX: 8.5, refY: 5, markerWidth: 9, markerHeight: 9, orient: 'auto-start-reverse', markerUnits: 'userSpaceOnUse' }, s('path', { d: 'M0 0.8 L9 5 L0 9.2 Z', class: `edge-head type-${type}` })));
    }
    const group = s('g');
    const labels = [];
    const rect = (id) => {
      const n = nodes.get(id);
      return { left: n.x, top: n.y, right: n.x + box.width, bottom: n.y + box.height, cx: n.x + box.width / 2, screenTop: n.y + off.y, screenMid: n.y + off.y + dev.height / 2 };
    };

    // navigation rail: the trunk line the top-level destinations sit on
    const nav = this.layout.nav;
    if (nav.length > 1) {
      const rs = nav.map(rect);
      if (down) {
        const y = rs[0].top - 84;
        group.append(s('path', { class: 'rail', d: `M${rs[0].cx} ${y} H${rs[rs.length - 1].cx}` }));
        for (const r of rs) {
          group.append(s('path', { class: 'rail', d: `M${r.cx} ${y} V${r.top - 8}` }));
          group.append(s('circle', { class: 'rail-stop', cx: r.cx, cy: y, r: 10 }));
        }
        labels.push(h('div', { class: 'rail-label', style: { left: `${rs[0].cx}px`, top: `${y - 30}px` } }, tv('navType', this.design.navigation.type)));
      } else {
        const x = rs[0].left - 84;
        group.append(s('path', { class: 'rail', d: `M${x} ${rs[0].screenMid} V${rs[rs.length - 1].screenMid}` }));
        for (const r of rs) {
          group.append(s('path', { class: 'rail', d: `M${x} ${r.screenMid} H${r.left - 8}` }));
          group.append(s('circle', { class: 'rail-stop', cx: x, cy: r.screenMid, r: 10 }));
        }
        labels.push(h('div', { class: 'rail-label', style: { left: `${x}px`, top: `${rs[0].screenMid - 46}px` } }, tv('navType', this.design.navigation.type)));
      }
    }

    // collect edges with their anchors
    const items = [];
    const incoming = new Map();
    for (const e of this.design.edges) {
      if (!nodes.has(e.from) || !nodes.has(e.to)) continue;
      const A = rect(e.from);
      const B = rect(e.to);
      const sy = A.screenTop + (this.hotspots.get(`${e.from}→${e.to}`) ?? dev.height / 2);
      const slot = incoming.get(e.to) ?? 0;
      incoming.set(e.to, slot + 1);
      items.push({ e, A, B, sy, slot, side: 1, lane: 0, chan: 0 });
    }

    if (down) {
      // leave from the side nearer the target, run down the gutter, cross in the gap above the target's row
      for (const it of items) it.side = it.B.cx >= it.A.cx ? 1 : -1;
      const bySide = new Map();
      for (const it of items) {
        const k = `${it.e.from}|${it.side}`;
        if (!bySide.has(k)) bySide.set(k, []);
        bySide.get(k).push(it);
      }
      for (const list of bySide.values()) {
        list.sort((p, q) => p.sy - q.sy);
        // the highest hotspot takes the outermost lane, so lines from one screen do not cross
        list.forEach((it, i) => (it.lane = it.B.top > it.sy ? list.length - 1 - i : i));
      }
      for (const it of items) {
        it.sx = it.side > 0 ? it.A.right + 3 : it.A.left - 3;
        it.gx = it.sx + it.side * (34 + it.lane * 18);
        it.tx = it.B.cx + (it.slot - ((incoming.get(it.e.to) ?? 1) - 1) / 2) * 56;
        it.ty = it.B.top - 8;
      }
      // channel lanes per target row: classic interval colouring so horizontal runs do not overlap
      const byRow = new Map();
      for (const it of items) {
        if (!byRow.has(it.B.top)) byRow.set(it.B.top, []);
        byRow.get(it.B.top).push(it);
      }
      for (const list of byRow.values()) {
        list.sort((p, q) => Math.min(p.gx, p.tx) - Math.min(q.gx, q.tx));
        const ends = [];
        for (const it of list) {
          const lo = Math.min(it.gx, it.tx);
          const hi = Math.max(it.gx, it.tx);
          let lane = ends.findIndex((end) => end < lo - 24);
          if (lane === -1) lane = ends.length;
          ends[lane] = hi;
          it.chan = lane;
        }
        const step = Math.min(20, 110 / Math.max(1, ends.length));
        for (const it of list) it.cy = it.ty - 132 - it.chan * step;
      }
    } else {
      const bySource = new Map();
      for (const it of items) {
        if (!bySource.has(it.e.from)) bySource.set(it.e.from, []);
        bySource.get(it.e.from).push(it);
      }
      for (const list of bySource.values()) {
        list.sort((p, q) => p.sy - q.sy);
        list.forEach((it, i) => (it.lane = i - (list.length - 1) / 2));
      }
    }

    // identical signs on one target are shown once; distinct ones stack
    const signs = new Map();
    for (const it of items) {
      const { e, A, B } = it;
      const type = EDGE_TYPES.includes(e.type) ? e.type : 'push';
      let d;
      let cross = false;
      let stop;
      let label;
      if (down) {
        cross = B.top <= A.top;
        d = roundedPath([[it.sx, it.sy], [it.gx, it.sy], [it.gx, it.cy], [it.tx, it.cy], [it.tx, it.ty]], 22);
        stop = { x: it.sx, y: it.sy };
        // several lines into one screen: fan the arrows out and stack their signs
        label = { x: B.cx, y: it.ty - 30, cls: 'at-top' };
      } else {
        const entryY = B.screenTop + Math.min(dev.height * 0.2, 150) + it.slot * 40;
        if (B.left > A.left) {
          const ax = A.right + 3;
          const bx = B.left - 8;
          const mx = clamp(ax + 90 + it.lane * 22, ax + 30, bx - 40);
          d = roundedPath([[ax, it.sy], [mx, it.sy], [mx, entryY], [bx, entryY]], 22);
          stop = { x: ax, y: it.sy };
          label = { x: bx - 22, y: entryY, cls: 'at-left' };
        } else {
          cross = true;
          const ax = A.right + 3;
          const bx = B.right + 8;
          const mx = Math.max(ax, bx) + 70 + Math.abs(it.lane) * 22;
          d = roundedPath([[ax, it.sy], [mx, it.sy], [mx, entryY], [bx, entryY]], 22);
          stop = { x: ax, y: it.sy };
          label = { x: bx + 22, y: entryY, cls: 'at-right' };
        }
      }
      const active = this.selected && (e.from === this.selected || e.to === this.selected);
      group.append(s('path', { class: 'edge-casing', d }));
      group.append(s('path', { class: ['edge', `type-${type}`, cross && 'is-cross', active && 'is-active'].filter(Boolean).join(' '), d, 'marker-end': `url(#${this.uid}-${type})` }));
      labels.push(h('div', { class: ['edge-stop', `type-${type}`, active && 'is-active'], style: { left: `${stop.x}px`, top: `${stop.y}px` } }));
      if (e.label) {
        const seen = signs.get(e.to) ?? [];
        signs.set(e.to, seen);
        const key = `${type}|${e.label}`;
        const prior = seen.find((x) => x.key === key);
        if (prior) {
          if (active) prior.el.classList.add('is-active');
        } else {
          const el = h('div', { class: ['edge-label', `type-${type}`, label.cls, active && 'is-active'], style: { left: `${label.x}px`, top: `${label.y + (down ? 0 : seen.length * 34)}px`, maxWidth: `${down ? box.width + 110 : 250}px`, '--slot': seen.length }, title: `${e.label} (${tv('edge', type)})` }, e.label);
          seen.push({ key, el });
          labels.push(el);
        }
      }
    }

    if (this.layout.orphans.length) {
      const first = rect(this.layout.orphans[0]);
      labels.push(h('div', { class: 'orphan-label', style: { left: `${first.left}px`, top: `${first.top - 70}px` } }, t('unconnected')));
    }

    this.edgeSvg.replaceChildren(defs, group);
    this.edgeSvg.setAttribute('width', this.layout.bounds.width);
    this.edgeSvg.setAttribute('height', this.layout.bounds.height);
    this.labelLayer.replaceChildren(...labels);
  }

  #renderLegend() {
    const used = EDGE_TYPES.filter((type) => this.design.edges.some((e) => e.type === type));
    this.legend.replaceChildren(
      ...used.map((type) => h('span', { class: `legend-item type-${type}` }, h('i'), tv('edge', type))),
    );
    this.legend.hidden = used.length === 0;
  }

  // ---- selection & highlight --------------------------------------------------

  select(id, { reveal = false } = {}) {
    this.selected = id && this.nodes.has(id) ? id : null;
    this.#applyClasses();
    this.route();
    if (reveal && this.selected) this.reveal(this.selected);
  }

  /** Dim everything that does not host the feature; outline it inside the mockups. */
  setHighlight(feature, screens) {
    this.highlight = feature ? { feature, screens: new Set(screens ?? []) } : screens ? { feature: null, screens: new Set(screens) } : null;
    this.#applyClasses();
    for (const n of this.nodes.values()) if (n.iframe) this.#applyHighlightIn(n.iframe);
  }

  #applyClasses() {
    this.el.classList.toggle('has-selection', Boolean(this.selected));
    this.el.classList.toggle('has-highlight', Boolean(this.highlight));
    for (const [id, n] of this.nodes) {
      n.el.classList.toggle('is-selected', id === this.selected);
      n.el.classList.toggle('is-hit', Boolean(this.highlight?.screens.has(id)));
    }
  }

  #applyHighlightIn(iframe) {
    let doc;
    try {
      doc = iframe.contentDocument;
    } catch {
      return;
    }
    if (!doc) return;
    for (const el of doc.querySelectorAll('[data-rd-hl]')) el.removeAttribute('data-rd-hl');
    const f = this.highlight?.feature;
    if (!f) return;
    for (const el of doc.querySelectorAll('[data-feature]')) {
      if ((el.getAttribute('data-feature') ?? '').split(/[\s,]+/).includes(f)) el.setAttribute('data-rd-hl', '');
    }
  }

  // ---- viewport -----------------------------------------------------------------

  #setView(x, y, z) {
    this.view = { x, y, z };
    if (z !== this.zoom) {
      // a new zoom draws the diagram at its new size, and resizes what stays constant on screen through --z
      this.zoom = z;
      this.world.style.transform = `scale(${z})`;
      this.el.style.setProperty('--z', z);
      this.el.style.setProperty('--grid', `${28 * z * (z < 0.35 ? 4 : 1)}px`);
      this.el.classList.toggle('zoom-far', z < 0.2);
      this.zoomLabel.textContent = `${Math.round(z * 100)}%`;
    }
    this.#place();
  }

  /**
   * Scroll the canvas to where `view` says. The scrolled area is the diagram
   * at this zoom with room around it, and it ends there: a view beyond it is
   * brought back to the edge, where a strip of the diagram is still in sight.
   */
  #place() {
    const vw = this.el.clientWidth;
    const vh = this.el.clientHeight;
    if (!this.layout || vw === 0 || vh === 0) return; // not on screen: placed when it is shown
    const b = this.layout.bounds;
    const { z } = this.view;
    const key = `${vw} ${vh} ${b.width} ${b.height} ${z}`;
    if (key !== this.spaceKey) {
      this.spaceKey = key;
      this.pad = { x: Math.max(0, vw - KEEP_IN_SIGHT), y: Math.max(0, vh - KEEP_IN_SIGHT) };
      this.space.style.width = `${Math.ceil(b.width * z) + this.pad.x * 2}px`;
      this.space.style.height = `${Math.ceil(b.height * z) + this.pad.y * 2}px`;
      this.world.style.left = `${this.pad.x}px`;
      this.world.style.top = `${this.pad.y}px`;
      // the dot grid starts at the diagram's origin
      this.scroller.style.backgroundPosition = `${this.pad.x}px ${this.pad.y}px`;
    }
    this.scroller.scrollLeft = this.pad.x - this.view.x;
    this.scroller.scrollTop = this.pad.y - this.view.y;
    this.placed = { left: this.scroller.scrollLeft, top: this.scroller.scrollTop };
    this.view.x = this.pad.x - this.placed.left;
    this.view.y = this.pad.y - this.placed.top;
  }

  /** Show the whole diagram. */
  fit() {
    if (!this.layout) return;
    const vw = this.el.clientWidth;
    const vh = this.el.clientHeight;
    if (vw === 0 || vh === 0) return;
    const b = this.layout.bounds;
    // world-space margin for rails and signs, screen-space inset for the legend and zoom controls
    const pad = this.layout.dir === 'down' ? { l: 90, r: 90, t: 150, b: 30 } : { l: 150, r: 60, t: 70, b: 40 };
    const inset = { top: 14, bottom: 62, side: 14 };
    const availW = vw - inset.side * 2;
    const availH = vh - inset.top - inset.bottom;
    const w = b.width + pad.l + pad.r;
    const hgt = b.height + pad.t + pad.b;
    const z = clamp(Math.min(availW / w, availH / hgt), 0.06, 0.9);
    const x = inset.side + (availW - w * z) / 2 + pad.l * z;
    const y = inset.top + (availH - hgt * z) / 2 + pad.t * z;
    this.#setView(x, y, z);
    this.autoFit = true;
  }

  zoomBy(factor, cx = this.el.clientWidth / 2, cy = this.el.clientHeight / 2) {
    const z = clamp(this.view.z * factor, 0.06, 1.6);
    const k = z / this.view.z;
    this.#setView(cx - (cx - this.view.x) * k, cy - (cy - this.view.y) * k, z);
    this.autoFit = false;
  }

  /** Pan a node into view if it is off screen. The zoom only changes when it is too small to recognize. */
  reveal(id) {
    const pos = this.layout?.nodes.get(id);
    if (!pos) return;
    const vw = this.el.clientWidth;
    const vh = this.el.clientHeight;
    const z = Math.max(this.view.z, 0.1);
    const box = this.box;
    const left = pos.x * z + this.view.x;
    const top = pos.y * z + this.view.y;
    const visible = z === this.view.z && left > 20 && top > 20 && left + box.width * z < vw - 20 && top + box.height * z < vh - 20;
    if (visible) return;
    this.#setView(vw / 2 - (pos.x + box.width / 2) * z, vh / 2 - (pos.y + box.height / 2) * z, z);
    this.autoFit = false;
  }

  #bindInput() {
    const el = this.el;
    /** @type {Map<number, {x: number, y: number}>} */
    const pointers = new Map();
    let drag = null;
    let pinch = null;

    el.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('.flow-controls, .flow-legend')) return;
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pointers.size === 1) {
        drag = { x: ev.clientX, y: ev.clientY, vx: this.view.x, vy: this.view.y, moved: false, target: ev.target };
      } else if (pointers.size === 2) {
        const [p, q] = [...pointers.values()];
        pinch = { dist: Math.hypot(p.x - q.x, p.y - q.y), z: this.view.z };
        if (drag) drag.moved = true;
      }
      el.setPointerCapture(ev.pointerId);
    });
    el.addEventListener('pointermove', (ev) => {
      if (!pointers.has(ev.pointerId)) return;
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pinch && pointers.size === 2) {
        const [p, q] = [...pointers.values()];
        const rect = el.getBoundingClientRect();
        const target = clamp((pinch.z * Math.hypot(p.x - q.x, p.y - q.y)) / pinch.dist, 0.06, 1.6);
        this.zoomBy(target / this.view.z, (p.x + q.x) / 2 - rect.left, (p.y + q.y) / 2 - rect.top);
        return;
      }
      if (!drag) return;
      const dx = ev.clientX - drag.x;
      const dy = ev.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      el.classList.add('is-panning');
      this.#setView(drag.vx + dx, drag.vy + dy, this.view.z);
      this.autoFit = false;
    });
    const end = (ev) => {
      if (!pointers.has(ev.pointerId)) return;
      pointers.delete(ev.pointerId);
      if (pointers.size < 2) pinch = null;
      if (pointers.size === 0 && drag) {
        el.classList.remove('is-panning');
        if (!drag.moved && ev.type === 'pointerup') {
          const node = drag.target.closest?.('.node');
          this.hooks.onSelect(node ? node.dataset.id : null);
        }
        drag = null;
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);

    // A click on the diagram would leave the keyboard with the scrolled box, where the browser's own keys
    // (space, page down) throw the diagram a window away and the canvas's keys are not heard. It goes to the canvas.
    this.scroller.addEventListener('focus', () => el.focus({ preventScroll: true }));

    // Two fingers or a wheel scroll the canvas, and the browser does that on its own. The view follows.
    this.scroller.addEventListener(
      'scroll',
      () => {
        const { scrollLeft, scrollTop } = this.scroller;
        if (Math.abs(scrollLeft - this.placed.left) < 1 && Math.abs(scrollTop - this.placed.top) < 1) return; // this view's own doing
        this.placed = { left: scrollLeft, top: scrollTop };
        this.view.x = this.pad.x - scrollLeft;
        this.view.y = this.pad.y - scrollTop;
        this.autoFit = false;
      },
      { passive: true },
    );

    el.addEventListener(
      'wheel',
      (ev) => {
        if (ev.ctrlKey || ev.metaKey) {
          // a pinch on a trackpad arrives as a wheel with ctrl held
          ev.preventDefault();
          const rect = el.getBoundingClientRect();
          this.zoomBy(Math.exp(-ev.deltaY * (ev.deltaMode === 1 ? 0.05 : 0.01)), ev.clientX - rect.left, ev.clientY - rect.top);
        } else if (!this.scroller.contains(/** @type {Node} */ (ev.target))) {
          // over the legend or the zoom buttons, which do not scroll: pass it on to the canvas
          ev.preventDefault();
          const k = ev.deltaMode === 1 ? 24 : 1;
          this.scroller.scrollBy(ev.deltaX * k, ev.deltaY * k);
        }
      },
      { passive: false },
    );

    el.addEventListener('keydown', (ev) => {
      if (ev.target !== el) return;
      const step = 80;
      if (ev.key === '+' || ev.key === '=') this.zoomBy(1.25);
      else if (ev.key === '-') this.zoomBy(0.8);
      else if (ev.key === '0' || ev.key === 'f') this.fit();
      else if (ev.key === 'Escape') this.hooks.onSelect(null);
      else if (ev.key === 'ArrowLeft') this.#setView(this.view.x + step, this.view.y, this.view.z);
      else if (ev.key === 'ArrowRight') this.#setView(this.view.x - step, this.view.y, this.view.z);
      else if (ev.key === 'ArrowUp') this.#setView(this.view.x, this.view.y + step, this.view.z);
      else if (ev.key === 'ArrowDown') this.#setView(this.view.x, this.view.y - step, this.view.z);
      else return;
      ev.preventDefault();
    });
  }
}

/** Orthogonal polyline through `pts` with rounded corners. */
function roundedPath(pts, radius) {
  // drop zero-length segments so corners are computed between real turns
  const p = pts.filter((pt, i) => i === 0 || Math.hypot(pt[0] - pts[i - 1][0], pt[1] - pts[i - 1][1]) > 0.5);
  if (p.length < 2) return '';
  let d = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [x0, y0] = p[i - 1];
    const [x1, y1] = p[i];
    const [x2, y2] = p[i + 1];
    const inLen = Math.hypot(x1 - x0, y1 - y0);
    const outLen = Math.hypot(x2 - x1, y2 - y1);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    const ax = x1 - ((x1 - x0) / inLen) * r;
    const ay = y1 - ((y1 - y0) / inLen) * r;
    const bx = x1 + ((x2 - x1) / outLen) * r;
    const by = y1 + ((y2 - y1) / outLen) * r;
    d += ` L${ax} ${ay} Q${x1} ${y1} ${bx} ${by}`;
  }
  const last = p[p.length - 1];
  return `${d} L${last[0]} ${last[1]}`;
}
