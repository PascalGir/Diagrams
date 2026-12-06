import { EVENT_KINDS, NODE_TYPES, type ProcessModel } from "./process";

/** Rend un identifiant valide en XML (NCName) et sans accents. */
export function safeId(raw: string): string {
  let id = (raw || "id")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9_.-]/g, "_");
  if (!/^[A-Za-z_]/.test(id)) id = "id_" + id;
  return id;
}

/**
 * Nettoie un modèle reçu de l'IA : identifiants valides et uniques,
 * références cohérentes, types connus.
 */
export function normalizeModel(input: ProcessModel): ProcessModel {
  const used = new Set<string>();
  const unique = (raw: string) => {
    let id = safeId(raw);
    const base = id;
    let i = 2;
    while (used.has(id)) id = `${base}_${i++}`;
    used.add(id);
    return id;
  };
  const laneMap = new Map<string, string>();
  const lanes = input.lanes.map((l) => {
    const id = unique(l.id);
    laneMap.set(l.id, id);
    return { id, name: l.name };
  });
  const nodeMap = new Map<string, string>();
  const nodes = input.nodes
    .filter((n) => (NODE_TYPES as readonly string[]).includes(n.type))
    .map((n) => {
      const id = unique(n.id);
      nodeMap.set(n.id, id);
      return {
        ...n,
        id,
        name: n.name ?? "",
        lane: n.lane ? laneMap.get(n.lane) ?? lanes[0]?.id ?? null : lanes[0]?.id ?? null,
        description: n.description ?? null,
        eventKind: n.eventKind && (EVENT_KINDS as readonly string[]).includes(n.eventKind) ? n.eventKind : null,
      };
    });
  const flows = input.flows
    .filter((f) => nodeMap.has(f.source) && nodeMap.has(f.target))
    .map((f) => ({
      id: unique(f.id || `Flow_${f.source}_${f.target}`),
      source: nodeMap.get(f.source)!,
      target: nodeMap.get(f.target)!,
      name: f.name ?? null,
      condition: f.condition ?? null,
    }));
  const dataObjects = (input.dataObjects ?? [])
    .filter((d) => nodeMap.has(d.node))
    .map((d) => ({ ...d, id: unique(d.id), node: nodeMap.get(d.node)! }));
  return { title: input.title, lanes, nodes, flows, dataObjects };
}
