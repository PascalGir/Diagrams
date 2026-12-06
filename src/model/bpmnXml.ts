import { BpmnModdle } from "bpmn-moddle";
import {
  isActivity,
  type DataObject,
  type EventKind,
  type Flow,
  type Lane,
  type NodeType,
  type ProcessModel,
  type ProcessNode,
} from "../../shared/process";
import type { Bounds, LayoutHints, Layout, Point } from "./layout";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const EVENT_DEF: Record<Exclude<EventKind, "none">, string> = {
  message: "messageEventDefinition",
  timer: "timerEventDefinition",
  error: "errorEventDefinition",
  signal: "signalEventDefinition",
  conditional: "conditionalEventDefinition",
  escalation: "escalationEventDefinition",
  terminate: "terminateEventDefinition",
};

const b = (x: Bounds) => `<dc:Bounds x="${Math.round(x.x)}" y="${Math.round(x.y)}" width="${Math.round(x.width)}" height="${Math.round(x.height)}" />`;
const wps = (pts: Point[]) => pts.map((p) => `<di:waypoint x="${Math.round(p.x)}" y="${Math.round(p.y)}" />`).join("");

/** Génère un BPMN 2.0 XML complet (sémantique + DI) à partir du modèle et de sa mise en page. */
export function toBpmnXml(model: ProcessModel, layout: Layout): string {
  const lines: string[] = [];
  const nodeIds = new Set(model.nodes.map((n) => n.id));
  const flows = model.flows.filter((f) => nodeIds.has(f.source) && nodeIds.has(f.target));
  const data = model.dataObjects.filter((d) => nodeIds.has(d.node));
  const title = model.title || "Processus";

  lines.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  lines.push(
    `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" id="Definitions_1" targetNamespace="http://bpmn.io/schema/bpmn" exporter="Process Designer AI" exporterVersion="0.1">`,
  );
  lines.push(`<bpmn:collaboration id="Collaboration_1"><bpmn:participant id="Participant_1" name="${esc(title)}" processRef="Process_1" /></bpmn:collaboration>`);
  lines.push(`<bpmn:process id="Process_1" isExecutable="false">`);
  if (model.lanes.length) {
    lines.push(`<bpmn:laneSet id="LaneSet_1">`);
    for (const l of model.lanes) {
      lines.push(`<bpmn:lane id="${l.id}" name="${esc(l.name)}">`);
      for (const n of model.nodes.filter((n) => (n.lane ?? model.lanes[0].id) === l.id))
        lines.push(`<bpmn:flowNodeRef>${n.id}</bpmn:flowNodeRef>`);
      lines.push(`</bpmn:lane>`);
    }
    lines.push(`</bpmn:laneSet>`);
  }
  for (const n of model.nodes) {
    const attrs = [`id="${n.id}"`];
    if (n.name) attrs.push(`name="${esc(n.name)}"`);
    if (n.type === "subProcess") attrs.push(`triggeredByEvent="false"`);
    const inner: string[] = [];
    if (n.description) inner.push(`<bpmn:documentation>${esc(n.description)}</bpmn:documentation>`);
    for (const f of flows.filter((f) => f.target === n.id)) inner.push(`<bpmn:incoming>${f.id}</bpmn:incoming>`);
    for (const f of flows.filter((f) => f.source === n.id)) inner.push(`<bpmn:outgoing>${f.id}</bpmn:outgoing>`);
    if (isActivity(n.type)) {
      const ins = data.filter((d) => d.node === n.id && d.direction === "input");
      if (ins.length) inner.push(`<bpmn:property id="Property_${n.id}" name="__targetRef_placeholder" />`);
      for (const d of ins)
        inner.push(
          `<bpmn:dataInputAssociation id="DataIn_${d.id}"><bpmn:sourceRef>${d.id}</bpmn:sourceRef><bpmn:targetRef>Property_${n.id}</bpmn:targetRef></bpmn:dataInputAssociation>`,
        );
      for (const d of data.filter((d) => d.node === n.id && d.direction === "output"))
        inner.push(`<bpmn:dataOutputAssociation id="DataOut_${d.id}"><bpmn:targetRef>${d.id}</bpmn:targetRef></bpmn:dataOutputAssociation>`);
    }
    const kind = n.eventKind && n.eventKind !== "none" ? n.eventKind : null;
    if (kind && n.type.endsWith("Event")) {
      if (kind === "terminate" && n.type !== "endEvent") {
        /* terminate n'existe que pour la fin */
      } else inner.push(`<bpmn:${EVENT_DEF[kind]} id="Def_${n.id}" />`);
    }
    lines.push(`<bpmn:${n.type} ${attrs.join(" ")}>${inner.join("")}</bpmn:${n.type}>`);
  }
  for (const f of flows) {
    const attrs = [`id="${f.id}"`, `sourceRef="${f.source}"`, `targetRef="${f.target}"`];
    const label = f.name || f.condition;
    if (label) attrs.push(`name="${esc(label)}"`);
    const cond = f.condition
      ? `<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${esc(f.condition)}</bpmn:conditionExpression>`
      : "";
    lines.push(`<bpmn:sequenceFlow ${attrs.join(" ")}>${cond}</bpmn:sequenceFlow>`);
  }
  for (const d of data) {
    lines.push(`<bpmn:dataObjectReference id="${d.id}" name="${esc(d.name)}" dataObjectRef="DataObject_${d.id}" />`);
    lines.push(`<bpmn:dataObject id="DataObject_${d.id}" />`);
  }
  lines.push(`</bpmn:process>`);

  lines.push(`<bpmndi:BPMNDiagram id="BPMNDiagram_1"><bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Collaboration_1">`);
  lines.push(`<bpmndi:BPMNShape id="Participant_1_di" bpmnElement="Participant_1" isHorizontal="true">${b(layout.pool)}</bpmndi:BPMNShape>`);
  for (const l of model.lanes) {
    const lb = layout.lanes.get(l.id);
    if (lb) lines.push(`<bpmndi:BPMNShape id="${l.id}_di" bpmnElement="${l.id}" isHorizontal="true">${b(lb)}</bpmndi:BPMNShape>`);
  }
  for (const n of model.nodes) {
    const nb = layout.nodes.get(n.id);
    if (!nb) continue;
    const extra = n.type === "exclusiveGateway" ? ` isMarkerVisible="true"` : n.type === "subProcess" ? ` isExpanded="false"` : "";
    lines.push(`<bpmndi:BPMNShape id="${n.id}_di" bpmnElement="${n.id}"${extra}>${b(nb)}</bpmndi:BPMNShape>`);
  }
  for (const d of data) {
    const db = layout.data.get(d.id);
    if (db) lines.push(`<bpmndi:BPMNShape id="${d.id}_di" bpmnElement="${d.id}">${b(db)}</bpmndi:BPMNShape>`);
  }
  for (const f of flows) {
    const pts = layout.edges.get(f.id);
    if (pts) lines.push(`<bpmndi:BPMNEdge id="${f.id}_di" bpmnElement="${f.id}">${wps(pts)}</bpmndi:BPMNEdge>`);
  }
  for (const d of data) {
    const node = model.nodes.find((n) => n.id === d.node)!;
    const pts = layout.dataEdges.get(d.id);
    if (!pts || !isActivity(node.type)) continue;
    const assoc = d.direction === "input" ? `DataIn_${d.id}` : `DataOut_${d.id}`;
    lines.push(`<bpmndi:BPMNEdge id="${assoc}_di" bpmnElement="${assoc}">${wps(pts)}</bpmndi:BPMNEdge>`);
  }
  lines.push(`</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>`);
  lines.push(`</bpmn:definitions>`);
  return lines.join("\n");
}

const KNOWN: Set<string> = new Set([
  "startEvent",
  "endEvent",
  "task",
  "userTask",
  "serviceTask",
  "manualTask",
  "sendTask",
  "receiveTask",
  "scriptTask",
  "businessRuleTask",
  "subProcess",
  "exclusiveGateway",
  "parallelGateway",
  "inclusiveGateway",
  "eventBasedGateway",
  "intermediateCatchEvent",
  "intermediateThrowEvent",
  "callActivity",
  "boundaryEvent",
  "complexGateway",
  "transaction",
]);

function mapType(t: string): NodeType {
  const local = t.replace(/^bpmn:/, "");
  const lower = local.charAt(0).toLowerCase() + local.slice(1);
  if (lower === "callActivity" || lower === "transaction") return "subProcess";
  if (lower === "boundaryEvent") return "intermediateCatchEvent";
  if (lower === "complexGateway") return "inclusiveGateway";
  return lower as NodeType;
}

function eventKindOf(el: any): EventKind | null {
  const defs: any[] = el.eventDefinitions ?? [];
  if (!defs.length) return null;
  const t: string = defs[0].$type.replace("bpmn:", "");
  const k = t.replace("EventDefinition", "").toLowerCase();
  return (["message", "timer", "error", "signal", "conditional", "escalation", "terminate"].includes(k) ? k : "none") as EventKind;
}

export interface ParsedDiagram {
  model: ProcessModel;
  hints: LayoutHints;
}

/** Lit un BPMN XML (y compris modifié à la main dans l'éditeur) et en extrait le modèle logique et les positions. */
export async function fromBpmnXml(xml: string): Promise<ParsedDiagram> {
  const moddle = new BpmnModdle();
  const { rootElement: defs } = (await moddle.fromXML(xml)) as any;
  const processes: any[] = (defs.rootElements ?? []).filter((e: any) => e.$type === "bpmn:Process");
  const collab = (defs.rootElements ?? []).find((e: any) => e.$type === "bpmn:Collaboration");
  const participant = collab?.participants?.[0];
  const model: ProcessModel = {
    title: participant?.name ?? processes[0]?.name ?? "",
    lanes: [],
    nodes: [],
    flows: [],
    dataObjects: [],
  };
  const nodeLane = new Map<string, string | null>();
  const assocToData = new Map<string, string>();

  const collectLanes = (laneSet: any) => {
    for (const lane of laneSet?.lanes ?? []) {
      if (lane.childLaneSet?.lanes?.length) {
        collectLanes(lane.childLaneSet);
        continue;
      }
      const l: Lane = { id: lane.id, name: lane.name ?? "" };
      model.lanes.push(l);
      for (const ref of lane.flowNodeRef ?? []) nodeLane.set(ref.id, lane.id);
    }
  };

  const walk = (container: any) => {
    for (const ls of container.laneSets ?? []) collectLanes(ls);
    for (const el of container.flowElements ?? []) {
      const local = el.$type.replace("bpmn:", "");
      const lower = local.charAt(0).toLowerCase() + local.slice(1);
      if (lower === "sequenceFlow") {
        const f: Flow = {
          id: el.id,
          source: el.sourceRef?.id,
          target: el.targetRef?.id,
          name: el.name ?? null,
          condition: el.conditionExpression?.body ?? null,
        };
        if (f.source && f.target) model.flows.push(f);
        continue;
      }
      if (lower === "dataObjectReference" || lower === "dataStoreReference" || lower === "dataObject") continue;
      if (!KNOWN.has(lower)) continue;
      const n: ProcessNode = {
        id: el.id,
        type: mapType(el.$type),
        name: el.name ?? "",
        lane: nodeLane.get(el.id) ?? null,
        description: el.documentation?.[0]?.text ?? null,
        eventKind: eventKindOf(el),
      };
      model.nodes.push(n);
      for (const a of el.dataInputAssociations ?? []) {
        const src = a.sourceRef?.[0];
        if (src && src.$type === "bpmn:DataObjectReference") {
          model.dataObjects.push({ id: src.id, name: src.name ?? "", direction: "input", node: el.id });
          assocToData.set(a.id, src.id);
        }
      }
      for (const a of el.dataOutputAssociations ?? []) {
        const tgt = a.targetRef;
        if (tgt && tgt.$type === "bpmn:DataObjectReference") {
          model.dataObjects.push({ id: tgt.id, name: tgt.name ?? "", direction: "output", node: el.id });
          assocToData.set(a.id, tgt.id);
        }
      }
    }
  };
  for (const p of processes) walk(p);
  // Données en double (une même donnée en entrée et en sortie) : on garde la première
  const seen = new Set<string>();
  model.dataObjects = model.dataObjects.filter((d: DataObject) => (seen.has(d.id) ? false : (seen.add(d.id), true)));

  const hints: LayoutHints = { nodes: new Map(), lanes: new Map(), nodeLane, edges: new Map(), data: new Map() };
  const nodeIds = new Set(model.nodes.map((n) => n.id));
  const laneIds = new Set(model.lanes.map((l) => l.id));
  const dataIds = new Set(model.dataObjects.map((d) => d.id));
  const flowIds = new Set(model.flows.map((f) => f.id));
  for (const diagram of defs.diagrams ?? []) {
    for (const di of diagram.plane?.planeElement ?? []) {
      const id = di.bpmnElement?.id;
      if (!id) continue;
      if (di.bounds) {
        const bb = { x: di.bounds.x, y: di.bounds.y, width: di.bounds.width, height: di.bounds.height };
        if (nodeIds.has(id)) hints.nodes.set(id, bb);
        else if (laneIds.has(id)) hints.lanes.set(id, bb);
        else if (dataIds.has(id)) hints.data.set(id, bb);
      } else if (di.waypoint && flowIds.has(id)) {
        hints.edges.set(
          id,
          di.waypoint.map((w: any) => ({ x: w.x, y: w.y })),
        );
      }
    }
  }
  for (const n of model.nodes) if (!nodeLane.has(n.id)) nodeLane.set(n.id, null);
  return { model, hints };
}
