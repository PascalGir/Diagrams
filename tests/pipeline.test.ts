import { describe, expect, it } from "vitest";
import { heuristicGenerate } from "../server/providers/offline";
import { autoLayout, incrementalLayout } from "../src/model/layout";
import { fromBpmnXml, toBpmnXml } from "../src/model/bpmnXml";
import { applyOperations, op } from "../shared/operations";
import { checkStructure } from "../shared/quality";
import type { ProcessModel } from "../shared/process";

const TEXT = `Le salarié saisit sa demande de congés dans l'outil RH.
Le manager examine la demande.
Si la demande est acceptée, le service RH enregistre les congés ; sinon le manager informe le salarié du refus.
Le salarié reçoit la confirmation.`;

const sample: ProcessModel = {
  title: "Achat",
  lanes: [
    { id: "L_Dem", name: "Demandeur" },
    { id: "L_Resp", name: "Responsable" },
  ],
  nodes: [
    { id: "S", type: "startEvent", name: "Besoin", lane: "L_Dem", description: null, eventKind: null },
    { id: "T1", type: "userTask", name: "Saisir la demande", lane: "L_Dem", description: "Formulaire", eventKind: null },
    { id: "T2", type: "userTask", name: "Valider", lane: "L_Resp", description: null, eventKind: null },
    { id: "G", type: "exclusiveGateway", name: "Approuvé ?", lane: "L_Resp", description: null, eventKind: null },
    { id: "T3", type: "serviceTask", name: "Commander", lane: "L_Dem", description: null, eventKind: null },
    { id: "E", type: "endEvent", name: "Fin", lane: "L_Dem", description: null, eventKind: null },
  ],
  flows: [
    { id: "F1", source: "S", target: "T1", name: null, condition: null },
    { id: "F2", source: "T1", target: "T2", name: null, condition: null },
    { id: "F3", source: "T2", target: "G", name: null, condition: null },
    { id: "F4", source: "G", target: "T3", name: "Oui", condition: null },
    { id: "F5", source: "G", target: "T1", name: "Non", condition: "refusé" },
    { id: "F6", source: "T3", target: "E", name: null, condition: null },
  ],
  dataObjects: [{ id: "D1", name: "Bon de commande", direction: "output", node: "T3" }],
};

describe("pipeline BPMN", () => {
  it("génère un XML relisible avec les mêmes éléments", async () => {
    const xml = toBpmnXml(sample, autoLayout(sample));
    const { model, hints } = await fromBpmnXml(xml);
    expect(model.nodes.map((n) => n.id).sort()).toEqual(sample.nodes.map((n) => n.id).sort());
    expect(model.flows).toHaveLength(6);
    expect(model.lanes.map((l) => l.name)).toEqual(["Demandeur", "Responsable"]);
    expect(model.nodes.find((n) => n.id === "T2")!.lane).toBe("L_Resp");
    expect(model.nodes.find((n) => n.id === "T1")!.description).toBe("Formulaire");
    expect(model.flows.find((f) => f.id === "F5")!.condition).toBe("refusé");
    expect(model.dataObjects).toEqual([{ id: "D1", name: "Bon de commande", direction: "output", node: "T3" }]);
    expect(hints.nodes.size).toBe(6);
  });

  it("place les nœuds dans leur couloir", () => {
    const l = autoLayout(sample);
    for (const n of sample.nodes) {
      const b = l.nodes.get(n.id)!;
      const lane = l.lanes.get(n.lane!)!;
      expect(b.y).toBeGreaterThanOrEqual(lane.y);
      expect(b.y + b.height).toBeLessThanOrEqual(lane.y + lane.height);
    }
  });

  it("conserve les positions existantes lors d'une modification", async () => {
    const xml = toBpmnXml(sample, autoLayout(sample));
    const parsed = await fromBpmnXml(xml);
    // déplacement manuel simulé
    parsed.hints.nodes.set("S", { ...parsed.hints.nodes.get("S")!, x: parsed.hints.nodes.get("S")!.x - 20 });
    const res = applyOperations(parsed.model, [
      op({ op: "remove_flow", id: "F6" }),
      op({ op: "add_node", id: "T4", type: "userTask", name: "Réceptionner", lane: "L_Dem" }),
      op({ op: "add_flow", id: "F7", source: "T3", target: "T4" }),
      op({ op: "add_flow", id: "F8", source: "T4", target: "E" }),
    ]);
    expect(res.errors).toEqual([]);
    const l2 = incrementalLayout(res.model, parsed.hints);
    expect(l2.nodes.get("S")!.x).toBe(parsed.hints.nodes.get("S")!.x);
    expect(l2.nodes.get("T1")).toEqual(parsed.hints.nodes.get("T1"));
    const t3 = l2.nodes.get("T3")!;
    const t4 = l2.nodes.get("T4")!;
    expect(t4.x).toBeGreaterThan(t3.x + t3.width);
    expect(l2.nodes.get("E")!.x).toBeGreaterThan(t4.x + t4.width);
    const { model } = await fromBpmnXml(toBpmnXml(res.model, l2));
    expect(model.nodes).toHaveLength(7);
  });

  it("détecte les anomalies structurelles", () => {
    const broken = applyOperations(sample, [op({ op: "remove_flow", id: "F6" }), op({ op: "add_node", id: "X", type: "task", name: "Isolée", lane: "L_Dem" })]).model;
    const issues = checkStructure(broken);
    expect(issues.some((i) => i.elementIds.includes("X") && i.category === "Connexion")).toBe(true);
    const dead = issues.find((i) => i.elementIds.includes("T3") && i.fix);
    expect(dead).toBeTruthy();
    const fixed = applyOperations(broken, dead!.fix!).model;
    expect(checkStructure(fixed).some((i) => i.elementIds.includes("T3") && i.category === "Fin")).toBe(false);
    expect(checkStructure(sample).filter((i) => i.severity === "error")).toEqual([]);
  });

  it("mode hors ligne : texte → diagramme cohérent", async () => {
    const res = heuristicGenerate({ title: "Congés", description: "", context: "", text: TEXT });
    const m = res.model;
    expect(m.lanes.map((l) => l.name)).toEqual(expect.arrayContaining(["Salarié", "Manager", "Service RH"]));
    expect(m.nodes.some((n) => n.type === "exclusiveGateway")).toBe(true);
    expect(checkStructure(m).filter((i) => i.severity === "error")).toEqual([]);
    const { model } = await fromBpmnXml(toBpmnXml(m, autoLayout(m)));
    expect(model.nodes.length).toBe(m.nodes.length);
  });
});
