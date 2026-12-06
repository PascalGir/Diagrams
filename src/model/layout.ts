import { isActivity, isEvent, isGateway, type NodeType, type ProcessModel } from "../../shared/process";

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}

export interface Layout {
  pool: Bounds;
  lanes: Map<string, Bounds>;
  nodes: Map<string, Bounds>;
  edges: Map<string, Point[]>;
  data: Map<string, Bounds>;
  dataEdges: Map<string, Point[]>;
}

export const POOL_X = 40;
export const POOL_Y = 40;
const POOL_HEADER = 30;
const COL_W = 170;
const ROW_H = 120;
const ROW_H_DATA = 170;
const MARGIN_X = 50;
const MIN_LANE_H = 140;

export function sizeOf(type: NodeType): { width: number; height: number } {
  if (isGateway(type)) return { width: 50, height: 50 };
  if (isEvent(type)) return { width: 36, height: 36 };
  return { width: 100, height: 80 };
}
export const DATA_SIZE = { width: 36, height: 50 };

const center = (b: Bounds): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

/** Détecte les arcs retour (boucles) par parcours en profondeur depuis les débuts. */
export function backEdges(model: ProcessModel): Set<string> {
  const adj = new Map<string, { id: string; target: string }[]>(model.nodes.map((n) => [n.id, []]));
  for (const f of model.flows) adj.get(f.source)?.push({ id: f.id, target: f.target });
  const state = new Map<string, 1 | 2>();
  const back = new Set<string>();
  const visit = (v: string) => {
    state.set(v, 1);
    for (const e of adj.get(v) ?? []) {
      if (!adj.has(e.target)) continue;
      const s = state.get(e.target);
      if (s === 1) back.add(e.id);
      else if (!s) visit(e.target);
    }
    state.set(v, 2);
  };
  const order = [
    ...model.nodes.filter((n) => n.type === "startEvent"),
    ...model.nodes.filter((n) => !model.flows.some((f) => f.target === n.id) && n.type !== "startEvent"),
    ...model.nodes,
  ];
  for (const n of order) if (!state.has(n.id)) visit(n.id);
  return back;
}

/** Rang = plus long chemin depuis une source, en ignorant les arcs retour. */
export function ranks(model: ProcessModel): Map<string, number> {
  const back = backEdges(model);
  const forward = model.flows.filter((f) => !back.has(f.id));
  const indeg = new Map(model.nodes.map((n) => [n.id, 0]));
  for (const f of forward) if (indeg.has(f.target) && indeg.has(f.source)) indeg.set(f.target, indeg.get(f.target)! + 1);
  const rank = new Map(model.nodes.map((n) => [n.id, 0]));
  const queue = model.nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  while (queue.length) {
    const v = queue.shift()!;
    for (const f of forward.filter((f) => f.source === v)) {
      if (!indeg.has(f.target)) continue;
      rank.set(f.target, Math.max(rank.get(f.target)!, rank.get(v)! + 1));
      indeg.set(f.target, indeg.get(f.target)! - 1);
      if (indeg.get(f.target) === 0) queue.push(f.target);
    }
  }
  return rank;
}

/** Positions existantes à conserver (issues du diagramme courant). */
export interface LayoutHints {
  nodes: Map<string, Bounds>;
  lanes: Map<string, Bounds>;
  /** couloir d'origine de chaque nœud */
  nodeLane: Map<string, string | null>;
  edges: Map<string, Point[]>;
  data: Map<string, Bounds>;
}

/**
 * Mise en page automatique : colonnes par rang, couloirs horizontaux,
 * lignes multiples dans un couloir pour séparer les branches.
 */
export function autoLayout(model: ProcessModel): Layout {
  const rank = ranks(model);
  const laneIds = model.lanes.length ? model.lanes.map((l) => l.id) : ["__none__"];
  const laneOf = (id: string) => {
    const n = model.nodes.find((n) => n.id === id)!;
    return n.lane && laneIds.includes(n.lane) ? n.lane : laneIds[0];
  };
  const hasData = new Set(model.dataObjects.map((d) => laneOf(d.node)));

  // Attribution des lignes dans chaque couloir
  const row = new Map<string, number>();
  const occupied = new Set<string>();
  const key = (lane: string, r: number, rowIdx: number) => `${lane}|${r}|${rowIdx}`;
  const sorted = [...model.nodes].sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  const back = backEdges(model);
  for (const n of sorted) {
    const lane = laneOf(n.id);
    const r = rank.get(n.id)!;
    let preferred = 0;
    const preds = model.flows.filter((f) => f.target === n.id && !back.has(f.id) && row.has(f.source));
    const samePred = preds.find((f) => laneOf(f.source) === lane);
    if (samePred) {
      const pred = model.nodes.find((x) => x.id === samePred.source)!;
      preferred = row.get(pred.id)!;
      if (isGateway(pred.type)) {
        const siblings = model.flows.filter((f) => f.source === pred.id && !back.has(f.id) && laneOf(f.target) === lane);
        const i = siblings.findIndex((f) => f.target === n.id);
        if (i > 0) preferred += i;
      }
    }
    let rr = preferred;
    while (occupied.has(key(lane, r, rr))) rr++;
    occupied.add(key(lane, r, rr));
    row.set(n.id, rr);
  }

  const maxRank = Math.max(0, ...rank.values());
  const contentX = POOL_X + POOL_HEADER + 30 + MARGIN_X;
  const poolWidth = contentX - POOL_X + (maxRank + 1) * COL_W + MARGIN_X;
  const lanes = new Map<string, Bounds>();
  let y = POOL_Y;
  const rowH = (lane: string) => (hasData.has(lane) ? ROW_H_DATA : ROW_H);
  for (const lane of laneIds) {
    const rows = Math.max(1, ...model.nodes.filter((n) => laneOf(n.id) === lane).map((n) => row.get(n.id)! + 1));
    const h = Math.max(MIN_LANE_H, rows * rowH(lane) + 20);
    lanes.set(lane, { x: POOL_X + POOL_HEADER, y, width: poolWidth - POOL_HEADER, height: h });
    y += h;
  }
  const pool = { x: POOL_X, y: POOL_Y, width: poolWidth, height: y - POOL_Y };

  const nodes = new Map<string, Bounds>();
  for (const n of model.nodes) {
    const lane = lanes.get(laneOf(n.id))!;
    const s = sizeOf(n.type);
    const cx = contentX + rank.get(n.id)! * COL_W + 50;
    const rh = rowH(laneOf(n.id));
    const cy = lane.y + 10 + row.get(n.id)! * rh + (hasData.has(laneOf(n.id)) ? rh - 70 : rh / 2);
    nodes.set(n.id, { x: Math.round(cx - s.width / 2), y: Math.round(cy - s.height / 2), ...s });
  }
  if (!model.lanes.length) lanes.clear();
  const layout: Layout = { pool, lanes, nodes, edges: new Map(), data: new Map(), dataEdges: new Map() };
  placeData(model, layout);
  routeAll(model, layout, back);
  return layout;
}

/**
 * Mise en page incrémentale : conserve la position des éléments existants
 * et ne place que les nouveaux éléments (ou ceux qui changent de couloir).
 */
export function incrementalLayout(model: ProcessModel, hints: LayoutHints): Layout {
  if (hints.nodes.size === 0) return autoLayout(model);
  const fresh = autoLayout(model);
  const laneIds = model.lanes.map((l) => l.id);
  const firstLane = laneIds[0];
  const laneOf = (lane: string | null) => (lane && laneIds.includes(lane) ? lane : firstLane);

  // Hauteurs de couloirs : on garde l'ancienne hauteur quand elle existe.
  const heights = new Map<string, number>();
  for (const id of laneIds) heights.set(id, hints.lanes.get(id)?.height ?? MIN_LANE_H);

  const oldPoolY = Math.min(...[...hints.lanes.values()].map((b) => b.y), ...[...hints.nodes.values()].map((b) => b.y - 40));
  const poolY = Number.isFinite(oldPoolY) ? oldPoolY : POOL_Y;
  const poolX = hints.lanes.size ? Math.min(...[...hints.lanes.values()].map((b) => b.x)) - POOL_HEADER : POOL_X;

  // Positions relatives dans le couloir d'origine
  type Placed = { id: string; lane: string; relY: number; x: number; w: number; h: number; keep: boolean };
  const placed: Placed[] = [];
  for (const n of model.nodes) {
    const lane = laneOf(n.lane);
    const old = hints.nodes.get(n.id);
    const s = sizeOf(n.type);
    if (old) {
      const oldLane = hints.nodeLane.get(n.id) ?? null;
      const oldLaneB = oldLane ? hints.lanes.get(oldLane) : undefined;
      if (lane && oldLane === lane && oldLaneB) {
        placed.push({ id: n.id, lane, relY: old.y - oldLaneB.y, x: old.x, w: s.width, h: s.height, keep: true });
        continue;
      }
      if (!lane) {
        placed.push({ id: n.id, lane: "", relY: old.y - poolY, x: old.x, w: s.width, h: s.height, keep: true });
        continue;
      }
      placed.push({ id: n.id, lane, relY: -1, x: old.x, w: s.width, h: s.height, keep: false });
      continue;
    }
    // Nouveau nœud : à droite de son prédécesseur placé, sinon à gauche de son successeur.
    const predFlow = model.flows.find((f) => f.target === n.id && hints.nodes.has(f.source) && model.nodes.some((m) => m.id === f.source));
    const succFlow = model.flows.find((f) => f.source === n.id && hints.nodes.has(f.target));
    let x = fresh.nodes.get(n.id)!.x;
    if (predFlow) {
      const p = hints.nodes.get(predFlow.source)!;
      x = p.x + p.width + 70;
    } else if (succFlow) {
      const t = hints.nodes.get(succFlow.target)!;
      x = t.x - 70 - s.width;
    } else {
      const predNew = model.flows.find((f) => f.target === n.id && placed.some((p) => p.id === f.source));
      if (predNew) {
        const p = placed.find((p) => p.id === predNew.source)!;
        x = p.x + p.w + 70;
      }
    }
    placed.push({ id: n.id, lane: lane ?? "", relY: -1, x, w: s.width, h: s.height, keep: false });
  }

  // Résolution des collisions dans chaque couloir
  const overlaps = (a: Placed, b: Placed) =>
    a.lane === b.lane && a.x < b.x + b.w + 20 && b.x < a.x + a.w + 20 && a.relY < b.relY + b.h + 20 && b.relY < a.relY + a.h + 20;
  const kept = placed.filter((p) => p.keep);
  for (const p of placed.filter((p) => !p.keep)) {
    const laneH = heights.get(p.lane) ?? MIN_LANE_H;
    const predFlow = model.flows.find((f) => f.target === p.id && placed.some((q) => q.id === f.source && q.lane === p.lane && q.relY >= 0));
    const pred = predFlow ? placed.find((q) => q.id === predFlow.source)! : null;
    p.relY = pred ? pred.relY + pred.h / 2 - p.h / 2 : laneH / 2 - p.h / 2;
    if (pred && kept.some((k) => overlaps(k, p))) {
      // Insertion dans une séquence : on décale vers la droite tout ce qui suit.
      const shift = p.w + 70;
      for (const k of kept) if (k.x >= p.x - 10 && k.id !== pred.id) k.x += shift;
    }
    let guard = 0;
    while (kept.some((k) => overlaps(k, p)) && guard++ < 50) p.relY += 100;
    kept.push(p);
    // Si le couloir devient trop petit, on l'agrandit
    if (p.lane) heights.set(p.lane, Math.max(heights.get(p.lane) ?? 0, p.relY + p.h + 30));
  }
  for (const p of placed) if (p.lane) heights.set(p.lane, Math.max(heights.get(p.lane)!, p.relY + p.h + 30));

  // Couloirs empilés dans l'ordre du modèle
  const right = Math.max(...placed.map((p) => p.x + p.w), ...[...hints.lanes.values()].map((b) => b.x + b.width - 60)) + 60;
  const lanes = new Map<string, Bounds>();
  let y = poolY;
  for (const id of laneIds) {
    lanes.set(id, { x: poolX + POOL_HEADER, y, width: right - poolX - POOL_HEADER, height: heights.get(id)! });
    y += heights.get(id)!;
  }
  if (!laneIds.length) y = Math.max(...placed.map((p) => poolY + p.relY + p.h)) + 40;
  const pool = { x: poolX, y: poolY, width: right - poolX, height: y - poolY };

  const nodes = new Map<string, Bounds>();
  for (const p of placed) {
    const top = p.lane ? lanes.get(p.lane)!.y : poolY;
    nodes.set(p.id, { x: Math.round(p.x), y: Math.round(top + p.relY), width: p.w, height: p.h });
  }
  const layout: Layout = { pool, lanes, nodes, edges: new Map(), data: new Map(), dataEdges: new Map() };

  // Données : on garde les positions si leur nœud n'a pas bougé
  placeData(model, layout);
  for (const d of model.dataObjects) {
    const old = hints.data.get(d.id);
    const oldNode = hints.nodes.get(d.node);
    const nowNode = nodes.get(d.node);
    if (old && oldNode && nowNode) {
      layout.data.set(d.id, { ...old, x: old.x + nowNode.x - oldNode.x, y: old.y + nowNode.y - oldNode.y });
    }
  }
  const back = backEdges(model);
  routeAll(model, layout, back);
  // Flux existants dont les extrémités n'ont pas bougé : on garde leur tracé
  for (const f of model.flows) {
    const old = hints.edges.get(f.id);
    const s0 = hints.nodes.get(f.source);
    const t0 = hints.nodes.get(f.target);
    const s1 = nodes.get(f.source);
    const t1 = nodes.get(f.target);
    if (old && s0 && t0 && s1 && t1 && same(s0, s1) && same(t0, t1)) layout.edges.set(f.id, old);
  }
  return layout;
}

const same = (a: Bounds, b: Bounds) => a.x === b.x && a.y === b.y;

function placeData(model: ProcessModel, layout: Layout) {
  const count = new Map<string, number>();
  for (const d of model.dataObjects) {
    const n = layout.nodes.get(d.node);
    if (!n) continue;
    const i = count.get(d.node) ?? 0;
    count.set(d.node, i + 1);
    const b = { x: n.x + i * 45 + (d.direction === "output" ? n.width - 20 : -16), y: n.y - DATA_SIZE.height - 15, ...DATA_SIZE };
    layout.data.set(d.id, b);
    const node = model.nodes.find((x) => x.id === d.node)!;
    if (!isActivity(node.type)) continue;
    const dc = center(b);
    const nc = center(n);
    const pts = [
      { x: dc.x, y: b.y + b.height },
      { x: dc.x < n.x ? n.x + 10 : Math.min(dc.x, n.x + n.width - 10), y: n.y },
    ];
    void nc;
    layout.dataEdges.set(d.id, d.direction === "input" ? pts : pts.reverse());
  }
}

function routeAll(model: ProcessModel, layout: Layout, back: Set<string>) {
  for (const f of model.flows) {
    const s = layout.nodes.get(f.source);
    const t = layout.nodes.get(f.target);
    if (!s || !t) continue;
    layout.edges.set(f.id, route(s, t, back.has(f.id)));
  }
}

/** Routage orthogonal simple entre deux formes. */
export function route(s: Bounds, t: Bounds, isBack: boolean): Point[] {
  const sc = center(s);
  const tc = center(t);
  if (isBack || tc.x < s.x) {
    const yb = Math.max(s.y + s.height, t.y + t.height) + 25;
    return [
      { x: sc.x, y: s.y + s.height },
      { x: sc.x, y: yb },
      { x: tc.x, y: yb },
      { x: tc.x, y: t.y + t.height },
    ];
  }
  if (Math.abs(sc.y - tc.y) < 2) return [{ x: s.x + s.width, y: sc.y }, { x: t.x, y: tc.y }];
  if (tc.x - sc.x < 20) {
    // même colonne : liaison verticale
    return sc.y < tc.y
      ? [{ x: sc.x, y: s.y + s.height }, { x: sc.x, y: t.y }]
      : [{ x: sc.x, y: s.y }, { x: sc.x, y: t.y + t.height }];
  }
  if (s.width === 50 && s.height === 50) {
    // depuis une passerelle : sortie par le haut ou le bas puis horizontal
    return [
      { x: sc.x, y: tc.y > sc.y ? s.y + s.height : s.y },
      { x: sc.x, y: tc.y },
      { x: t.x, y: tc.y },
    ];
  }
  const mx = Math.round((s.x + s.width + t.x) / 2);
  return [
    { x: s.x + s.width, y: sc.y },
    { x: mx, y: sc.y },
    { x: mx, y: tc.y },
    { x: t.x, y: tc.y },
  ];
}
