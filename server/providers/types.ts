import type {
  AssistantRequest,
  AssistantResponse,
  GenerateRequest,
  GenerateResponse,
  ReviewRequest,
  ReviewResponse,
} from "../../shared/process";

/**
 * Contrat d'un fournisseur d'IA. Pour brancher un autre modèle (autre fournisseur,
 * modèle local…), il suffit d'implémenter cette interface et de l'enregistrer
 * dans `server/providers/index.ts`.
 */
export interface AIProvider {
  readonly name: string;
  /** Texte libre → modèle de processus (+ questions si ambiguïtés) */
  generate(req: GenerateRequest): Promise<GenerateResponse>;
  /** Instruction en langage naturel → opérations sur le modèle existant */
  assist(req: AssistantRequest): Promise<AssistantResponse>;
  /** Cohérence texte initial / diagramme */
  review(req: ReviewRequest): Promise<ReviewResponse>;
}
