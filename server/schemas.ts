import { z } from "zod";
import { EVENT_KINDS, NODE_TYPES, OPERATION_KINDS } from "../shared/process";

export const NodeSchema = z.object({
  id: z.string().describe("Identifiant court et unique, lettres/chiffres/_ (ex. Task_Valider)"),
  type: z.enum(NODE_TYPES),
  name: z.string().describe("Libellé court, verbe à l'infinitif pour une activité, question pour une décision"),
  lane: z.string().nullable().describe("id du couloir (acteur/service) ou null"),
  description: z.string().nullable(),
  eventKind: z.enum(EVENT_KINDS).nullable().describe("Pour les événements uniquement (message, timer…), sinon null"),
});

export const FlowSchema = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  name: z.string().nullable().describe("Libellé de l'issue (ex. Oui / Non) pour les sorties de décision"),
  condition: z.string().nullable(),
});

export const GenerateSchema = z.object({
  title: z.string(),
  summary: z.string().describe("Résumé en 2-3 phrases de ce qui a été compris"),
  lanes: z.array(z.object({ id: z.string(), name: z.string() })),
  nodes: z.array(NodeSchema),
  flows: z.array(FlowSchema),
  dataObjects: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      direction: z.enum(["input", "output"]),
      node: z.string().describe("id de l'activité qui consomme ou produit la donnée"),
    }),
  ),
  questions: z.array(z.object({ question: z.string(), context: z.string().nullable() })),
  assumptions: z.array(z.string()),
});

export const OperationSchema = z.object({
  op: z.enum(OPERATION_KINDS),
  id: z.string(),
  name: z.string().nullable(),
  type: z.enum(NODE_TYPES).nullable(),
  lane: z.string().nullable(),
  description: z.string().nullable(),
  eventKind: z.enum(EVENT_KINDS).nullable(),
  source: z.string().nullable(),
  target: z.string().nullable(),
  condition: z.string().nullable(),
  direction: z.enum(["input", "output"]).nullable(),
  node: z.string().nullable(),
  reason: z.string(),
});

export const AssistSchema = z.object({
  reply: z.string(),
  operations: z.array(OperationSchema),
  questions: z.array(z.string()),
});

export const ReviewSchema = z.object({
  issues: z.array(
    z.object({
      severity: z.enum(["error", "warning", "info"]),
      category: z.string(),
      message: z.string(),
      elementIds: z.array(z.string()),
      fixLabel: z.string().nullable(),
      fix: z.array(OperationSchema).nullable(),
    }),
  ),
});
