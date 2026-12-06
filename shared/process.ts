/**
 * Modèle intermédiaire indépendant de BPMN, échangé avec l'IA.
 * Le diagramme BPMN (XML + DI) reste la source de vérité dans l'éditeur ;
 * ce modèle en est une vue logique simplifiée.
 */

export const NODE_TYPES = [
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
] as const;

export type NodeType = (typeof NODE_TYPES)[number];

export const EVENT_KINDS = ["none", "message", "timer", "error", "signal", "conditional", "escalation", "terminate"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export interface Lane {
  id: string;
  name: string;
}

export interface ProcessNode {
  id: string;
  type: NodeType;
  name: string;
  lane: string | null;
  description: string | null;
  eventKind: EventKind | null;
}

export interface Flow {
  id: string;
  source: string;
  target: string;
  name: string | null;
  condition: string | null;
}

export interface DataObject {
  id: string;
  name: string;
  /** input : consommé par le nœud ; output : produit par le nœud */
  direction: "input" | "output";
  node: string;
}

export interface ProcessModel {
  title: string;
  lanes: Lane[];
  nodes: ProcessNode[];
  flows: Flow[];
  dataObjects: DataObject[];
}

export interface ClarificationQuestion {
  question: string;
  context: string | null;
}

export interface GenerateRequest {
  title: string;
  description: string;
  context: string;
  text: string;
  /** Réponses de l'utilisateur à des questions précédentes */
  answers?: { question: string; answer: string }[];
}

export interface GenerateResponse {
  model: ProcessModel;
  summary: string;
  questions: ClarificationQuestion[];
  assumptions: string[];
  provider: string;
}

export const OPERATION_KINDS = [
  "add_node",
  "update_node",
  "remove_node",
  "add_flow",
  "update_flow",
  "remove_flow",
  "add_lane",
  "rename_lane",
  "remove_lane",
  "add_data_object",
  "remove_data_object",
] as const;

export type OperationKind = (typeof OPERATION_KINDS)[number];

/**
 * Opération atomique sur le modèle. Schéma volontairement « plat » :
 * seuls les champs utiles à l'opération sont renseignés, les autres valent null.
 */
export interface Operation {
  op: OperationKind;
  /** Identifiant de l'élément visé ou créé */
  id: string;
  name: string | null;
  type: NodeType | null;
  lane: string | null;
  description: string | null;
  eventKind: EventKind | null;
  source: string | null;
  target: string | null;
  condition: string | null;
  direction: "input" | "output" | null;
  node: string | null;
  /** Courte justification affichée à l'utilisateur */
  reason: string;
}

export interface AssistantMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AssistantRequest {
  instruction: string;
  model: ProcessModel;
  selectedId: string | null;
  history: AssistantMessage[];
  sourceText: string;
}

export interface AssistantResponse {
  reply: string;
  operations: Operation[];
  questions: string[];
  provider: string;
}

export type IssueSeverity = "error" | "warning" | "info";

export interface QualityIssue {
  id: string;
  severity: IssueSeverity;
  category: string;
  message: string;
  elementIds: string[];
  /** Corrections proposées, applicables directement */
  fix: Operation[] | null;
  fixLabel: string | null;
}

export interface ReviewRequest {
  model: ProcessModel;
  sourceText: string;
}

export interface ReviewResponse {
  issues: QualityIssue[];
  provider: string;
}

export function isGateway(t: NodeType): boolean {
  return t.endsWith("Gateway");
}
export function isEvent(t: NodeType): boolean {
  return t.endsWith("Event");
}
export function isActivity(t: NodeType): boolean {
  return !isGateway(t) && !isEvent(t);
}
