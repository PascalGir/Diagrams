import { op } from "./operations";
import { isActivity, isGateway, type ProcessModel, type QualityIssue } from "./process";

/**
 * Contrôles structurels déterministes (sans IA).
 * La cohérence texte / diagramme est vérifiée côté serveur par l'IA.
 */
export function checkStructure(model: ProcessModel): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const nodes = new Map(model.nodes.map((n) => [n.id, n]));
  const out = new Map<string, string[]>();
  const inc = new Map<string, string[]>();
  for (const n of model.nodes) {
    out.set(n.id, []);
    inc.set(n.id, []);
  }
  for (const f of model.flows) {
    out.get(f.source)?.push(f.target);
    inc.get(f.target)?.push(f.source);
  }
  let seq = 0;
  const push = (i: Omit<QualityIssue, "id" | "fix" | "fixLabel"> & Partial<Pick<QualityIssue, "fix" | "fixLabel">>) =>
    issues.push({ id: `q${++seq}`, fix: null, fixLabel: null, ...i });
  const label = (id: string) => {
    const n = nodes.get(id);
    return n ? `« ${n.name || n.id} »` : id;
  };

  const starts = model.nodes.filter((n) => n.type === "startEvent");
  const ends = model.nodes.filter((n) => n.type === "endEvent");
  if (model.nodes.length === 0) return issues;
  if (starts.length === 0)
    push({ severity: "error", category: "Début", message: "Le processus n'a pas d'événement de début.", elementIds: [] });
  if (ends.length === 0)
    push({ severity: "error", category: "Fin", message: "Le processus n'a pas d'événement de fin.", elementIds: [] });

  for (const n of model.nodes) {
    const o = out.get(n.id)!;
    const i = inc.get(n.id)!;
    if (o.length === 0 && i.length === 0) {
      push({
        severity: "error",
        category: "Connexion",
        message: `L'élément ${label(n.id)} n'est relié à rien.`,
        elementIds: [n.id],
      });
      continue;
    }
    if (n.type !== "startEvent" && i.length === 0)
      push({
        severity: "warning",
        category: "Connexion",
        message: `L'élément ${label(n.id)} n'a aucun flux entrant : il ne peut jamais être atteint.`,
        elementIds: [n.id],
      });
    if (n.type !== "endEvent" && o.length === 0) {
      const endId = `Fin_${n.id}`;
      push({
        severity: "error",
        category: "Fin",
        message: `Le chemin s'arrête après ${label(n.id)} sans événement de fin.`,
        elementIds: [n.id],
        fixLabel: "Ajouter un événement de fin",
        fix: [
          op({ op: "add_node", id: endId, type: "endEvent", name: "Fin", lane: n.lane, reason: "Terminer le chemin" }),
          op({ op: "add_flow", id: `Flux_${endId}`, source: n.id, target: endId, reason: "Relier à la fin" }),
        ],
      });
    }
    if (n.type === "endEvent" && o.length > 0)
      push({
        severity: "warning",
        category: "Fin",
        message: `L'événement de fin ${label(n.id)} a des flux sortants.`,
        elementIds: [n.id],
      });
    if (n.type === "startEvent" && i.length > 0)
      push({
        severity: "warning",
        category: "Début",
        message: `L'événement de début ${label(n.id)} a des flux entrants.`,
        elementIds: [n.id],
      });
    if (isGateway(n.type)) {
      const flowsOut = model.flows.filter((f) => f.source === n.id);
      if (flowsOut.length < 2 && inc.get(n.id)!.length < 2)
        push({
          severity: "error",
          category: "Décision",
          message: `La passerelle ${label(n.id)} n'a pas au moins deux issues.`,
          elementIds: [n.id],
        });
      if ((n.type === "exclusiveGateway" || n.type === "inclusiveGateway") && flowsOut.length >= 2) {
        const unnamed = flowsOut.filter((f) => !f.name && !f.condition);
        if (unnamed.length > 0)
          push({
            severity: "warning",
            category: "Décision",
            message: `La décision ${label(n.id)} a ${unnamed.length} issue(s) sans condition.`,
            elementIds: [n.id, ...unnamed.map((f) => f.id)],
          });
      }
    }
    if (isActivity(n.type) && !n.name.trim())
      push({
        severity: "warning",
        category: "Libellé",
        message: `Une activité (${n.id}) n'a pas de nom.`,
        elementIds: [n.id],
      });
    if (model.lanes.length > 0 && !n.lane)
      push({
        severity: "info",
        category: "Couloir",
        message: `L'élément ${label(n.id)} n'est rattaché à aucun couloir.`,
        elementIds: [n.id],
      });
  }

  // Chemins qui n'atteignent jamais un événement de fin
  const reachesEnd = new Set<string>(ends.map((e) => e.id));
  let grown = true;
  while (grown) {
    grown = false;
    for (const n of model.nodes) {
      if (reachesEnd.has(n.id)) continue;
      if (out.get(n.id)!.some((t) => reachesEnd.has(t))) {
        reachesEnd.add(n.id);
        grown = true;
      }
    }
  }
  const stuck = model.nodes.filter((n) => !reachesEnd.has(n.id) && out.get(n.id)!.length > 0);
  // Boucles sans sortie : composantes fortement connexes sans issue vers une fin
  for (const comp of stronglyConnected(model)) {
    if (comp.length < 2 && !out.get(comp[0])!.includes(comp[0])) continue;
    if (comp.every((id) => !reachesEnd.has(id)))
      push({
        severity: "error",
        category: "Boucle",
        message: `Boucle sans sortie entre ${comp.map(label).join(", ")}.`,
        elementIds: comp,
      });
    else if (!comp.some((id) => isGateway(nodes.get(id)!.type)))
      push({
        severity: "warning",
        category: "Boucle",
        message: `Boucle sans passerelle de décision entre ${comp.map(label).join(", ")} : la sortie de boucle n'est pas explicite.`,
        elementIds: comp,
      });
  }
  const loopIds = new Set(issues.filter((i) => i.category === "Boucle").flatMap((i) => i.elementIds));
  const stuckOutsideLoops = stuck.filter((n) => !loopIds.has(n.id));
  if (stuckOutsideLoops.length > 0 && ends.length > 0)
    push({
      severity: "warning",
      category: "Fin",
      message: `Ces éléments ne mènent à aucun événement de fin : ${stuckOutsideLoops.map((n) => label(n.id)).join(", ")}.`,
      elementIds: stuckOutsideLoops.map((n) => n.id),
    });

  for (const d of model.dataObjects)
    if (!nodes.has(d.node))
      push({ severity: "info", category: "Données", message: `La donnée « ${d.name} » n'est liée à aucune étape.`, elementIds: [d.id] });

  return issues;
}

/** Algorithme de Tarjan */
export function stronglyConnected(model: ProcessModel): string[][] {
  const adj = new Map<string, string[]>(model.nodes.map((n) => [n.id, []]));
  for (const f of model.flows) adj.get(f.source)?.push(f.target);
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const on = new Set<string>();
  const res: string[][] = [];
  const visit = (v: string) => {
    idx.set(v, index);
    low.set(v, index++);
    stack.push(v);
    on.add(v);
    for (const w of adj.get(v) ?? []) {
      if (!adj.has(w)) continue;
      if (!idx.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (on.has(w)) low.set(v, Math.min(low.get(v)!, idx.get(w)!));
    }
    if (low.get(v) === idx.get(v)) {
      const comp: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        on.delete(w);
        comp.push(w);
      } while (w !== v);
      res.push(comp);
    }
  };
  for (const v of adj.keys()) if (!idx.has(v)) visit(v);
  return res;
}
