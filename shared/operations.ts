import type { Operation, ProcessModel, ProcessNode } from "./process";

export interface ApplyResult {
  model: ProcessModel;
  added: Set<string>;
  changed: Set<string>;
  removed: Set<string>;
  errors: string[];
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

/**
 * Applique une liste d'opérations à un modèle, sans toucher aux éléments non concernés.
 * Les opérations invalides sont ignorées et signalées dans `errors`.
 */
export function applyOperations(input: ProcessModel, ops: Operation[]): ApplyResult {
  const model = clone(input);
  const added = new Set<string>();
  const changed = new Set<string>();
  const removed = new Set<string>();
  const errors: string[] = [];

  const nodeById = () => new Map(model.nodes.map((n) => [n.id, n]));
  const exists = (id: string) =>
    model.nodes.some((n) => n.id === id) ||
    model.flows.some((f) => f.id === id) ||
    model.lanes.some((l) => l.id === id) ||
    model.dataObjects.some((d) => d.id === id);
  const uniqueId = (base: string) => {
    let id = base.replace(/[^A-Za-z0-9_-]/g, "_");
    if (!/^[A-Za-z_]/.test(id)) id = "id_" + id;
    let i = 2;
    const root = id;
    while (exists(id)) id = `${root}_${i++}`;
    return id;
  };

  const removeNode = (id: string) => {
    model.nodes = model.nodes.filter((n) => n.id !== id);
    for (const f of model.flows.filter((f) => f.source === id || f.target === id)) removed.add(f.id);
    model.flows = model.flows.filter((f) => f.source !== id && f.target !== id);
    for (const d of model.dataObjects.filter((d) => d.node === id)) removed.add(d.id);
    model.dataObjects = model.dataObjects.filter((d) => d.node !== id);
    removed.add(id);
  };

  // Les identifiants créés peuvent être renommés pour éviter les collisions : on garde la table.
  const alias = new Map<string, string>();
  const ref = (id: string | null) => (id ? alias.get(id) ?? id : id);

  for (const op of ops) {
    const id = ref(op.id) as string;
    switch (op.op) {
      case "add_node": {
        if (!op.type) {
          errors.push(`add_node ${op.id} : type manquant`);
          break;
        }
        const newId = exists(op.id) ? uniqueId(op.id) : op.id;
        alias.set(op.id, newId);
        const lane = ref(op.lane);
        const node: ProcessNode = {
          id: newId,
          type: op.type,
          name: op.name ?? "",
          lane: lane && model.lanes.some((l) => l.id === lane) ? lane : model.lanes[0]?.id ?? null,
          description: op.description ?? null,
          eventKind: op.eventKind ?? null,
        };
        model.nodes.push(node);
        added.add(newId);
        break;
      }
      case "update_node": {
        const n = nodeById().get(id);
        if (!n) {
          errors.push(`update_node : élément ${op.id} introuvable`);
          break;
        }
        if (op.name != null) n.name = op.name;
        if (op.type != null) n.type = op.type;
        if (op.lane != null) {
          const lane = ref(op.lane);
          if (model.lanes.some((l) => l.id === lane)) n.lane = lane;
          else errors.push(`update_node ${op.id} : couloir ${op.lane} introuvable`);
        }
        if (op.description != null) n.description = op.description;
        if (op.eventKind != null) n.eventKind = op.eventKind;
        if (!added.has(n.id)) changed.add(n.id);
        break;
      }
      case "remove_node": {
        if (!nodeById().has(id)) {
          errors.push(`remove_node : élément ${op.id} introuvable`);
          break;
        }
        removeNode(id);
        break;
      }
      case "add_flow": {
        const s = ref(op.source);
        const t = ref(op.target);
        const nodes = nodeById();
        if (!s || !t || !nodes.has(s) || !nodes.has(t)) {
          errors.push(`add_flow ${op.id} : source ou cible introuvable`);
          break;
        }
        const newId = exists(op.id) ? uniqueId(op.id) : op.id;
        alias.set(op.id, newId);
        model.flows.push({ id: newId, source: s, target: t, name: op.name ?? null, condition: op.condition ?? null });
        added.add(newId);
        break;
      }
      case "update_flow": {
        const f = model.flows.find((f) => f.id === id);
        if (!f) {
          errors.push(`update_flow : flux ${op.id} introuvable`);
          break;
        }
        if (op.name != null) f.name = op.name;
        if (op.condition != null) f.condition = op.condition;
        const nodes = nodeById();
        const s = ref(op.source);
        const t = ref(op.target);
        if (s && nodes.has(s)) f.source = s;
        if (t && nodes.has(t)) f.target = t;
        if (!added.has(f.id)) changed.add(f.id);
        break;
      }
      case "remove_flow": {
        if (!model.flows.some((f) => f.id === id)) {
          errors.push(`remove_flow : flux ${op.id} introuvable`);
          break;
        }
        model.flows = model.flows.filter((f) => f.id !== id);
        removed.add(id);
        break;
      }
      case "add_lane": {
        const newId = exists(op.id) ? uniqueId(op.id) : op.id;
        alias.set(op.id, newId);
        model.lanes.push({ id: newId, name: op.name ?? "Nouveau couloir" });
        added.add(newId);
        break;
      }
      case "rename_lane": {
        const l = model.lanes.find((l) => l.id === id);
        if (!l || op.name == null) {
          errors.push(`rename_lane : couloir ${op.id} introuvable`);
          break;
        }
        l.name = op.name;
        changed.add(l.id);
        break;
      }
      case "remove_lane": {
        const idx = model.lanes.findIndex((l) => l.id === id);
        if (idx < 0) {
          errors.push(`remove_lane : couloir ${op.id} introuvable`);
          break;
        }
        model.lanes.splice(idx, 1);
        const fallback = ref(op.lane) ?? model.lanes[0]?.id ?? null;
        for (const n of model.nodes)
          if (n.lane === id) {
            n.lane = fallback;
            changed.add(n.id);
          }
        removed.add(id);
        break;
      }
      case "add_data_object": {
        const nodeId = ref(op.node);
        if (!nodeId || !nodeById().has(nodeId)) {
          errors.push(`add_data_object ${op.id} : nœud lié introuvable`);
          break;
        }
        const newId = exists(op.id) ? uniqueId(op.id) : op.id;
        alias.set(op.id, newId);
        model.dataObjects.push({ id: newId, name: op.name ?? "Donnée", direction: op.direction ?? "input", node: nodeId });
        added.add(newId);
        break;
      }
      case "remove_data_object": {
        if (!model.dataObjects.some((d) => d.id === id)) {
          errors.push(`remove_data_object : ${op.id} introuvable`);
          break;
        }
        model.dataObjects = model.dataObjects.filter((d) => d.id !== id);
        removed.add(id);
        break;
      }
    }
  }
  for (const id of added) changed.delete(id);
  return { model, added, changed, removed, errors };
}

/** Raccourci pour construire une opération en ne renseignant que l'utile. */
export function op(partial: Partial<Operation> & Pick<Operation, "op" | "id">): Operation {
  return {
    name: null,
    type: null,
    lane: null,
    description: null,
    eventKind: null,
    source: null,
    target: null,
    condition: null,
    direction: null,
    node: null,
    reason: "",
    ...partial,
  };
}
