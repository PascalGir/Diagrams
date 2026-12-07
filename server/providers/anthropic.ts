import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { normalizeModel } from "../../shared/normalize";
import { checkStructure } from "../../shared/quality";
import { validateGenerated } from "../../shared/validate";
import type {
  AssistantRequest,
  AssistantResponse,
  GenerateRequest,
  GenerateResponse,
  ReviewRequest,
  ReviewResponse,
} from "../../shared/process";
import { ASSIST_SYSTEM, GENERATE_SYSTEM, REVIEW_SYSTEM } from "../prompts";
import { AssistSchema, GenerateSchema, ReviewSchema } from "../schemas";
import type { AIProvider } from "./types";

type Effort = "low" | "medium" | "high";

/** Fournisseur Claude (Anthropic). Modèle configurable via AI_MODEL. */
export class AnthropicProvider implements AIProvider {
  readonly name: string;
  private client: Anthropic;

  constructor(opts: { apiKey?: string; model?: string; browser?: boolean } = {}) {
    const env = typeof process !== "undefined" ? process.env : {};
    this.model = opts.model || env.AI_MODEL || "claude-opus-5-5";
    // Clé fournie par l'utilisateur depuis l'interface, sinon configuration du serveur.
    // En mode site statique, l'appel part directement du navigateur avec la clé de l'utilisateur.
    this.client = opts.apiKey
      ? new Anthropic({ apiKey: opts.apiKey, dangerouslyAllowBrowser: Boolean(opts.browser) })
      : new Anthropic();
    this.name = `anthropic:${this.model}${opts.apiKey ? " (clé utilisateur)" : ""}`;
  }

  private model: string;

  /** Vérifie que la clé est valide et que le modèle est accessible. */
  async check(): Promise<void> {
    await this.client.models.retrieve(this.model);
  }

  private async ask<S extends z.ZodType>(system: string, user: string, schema: S, effort: Effort, history: Anthropic.Beta.BetaMessageParam[] = []): Promise<z.infer<S>> {
    const response = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: 16000,
      // Repli automatique sur un autre modèle si la requête est déclinée par les filtres de sécurité
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort, format: betaZodOutputFormat(schema) },
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages: [...history, { role: "user", content: user }],
    });
    if (response.stop_reason === "refusal") throw new Error("La demande a été refusée par le modèle.");
    if (response.stop_reason === "max_tokens") throw new Error("La réponse du modèle a été tronquée (processus trop long).");
    if (!response.parsed_output) throw new Error("Réponse du modèle illisible.");
    return response.parsed_output as z.infer<S>;
  }

  async generate(req: GenerateRequest): Promise<GenerateResponse> {
    const parts = [
      `Titre du processus : ${req.title || "(non précisé)"}`,
      req.description ? `Description : ${req.description}` : "",
      req.context ? `Informations complémentaires : ${req.context}` : "",
      `Texte décrivant le processus :\n"""\n${req.text}\n"""`,
    ];
    if (req.answers?.length)
      parts.push(
        "Réponses de l'utilisateur aux questions précédentes :\n" +
          req.answers.map((a) => `- Q : ${a.question}\n  R : ${a.answer}`).join("\n"),
      );
    const user = parts.filter(Boolean).join("\n\n");
    let out = await this.ask(GENERATE_SYSTEM, user, GenerateSchema, "high");
    const toModel = (o: typeof out) =>
      normalizeModel({ title: o.title || req.title, lanes: o.lanes, nodes: o.nodes, flows: o.flows, dataObjects: o.dataObjects });
    let model = toModel(out);
    // Validation : si le découpage est insuffisant (ex. une seule case), seconde tentative avec les problèmes relevés.
    const problems = validateGenerated(model, req.text);
    if (problems.length) {
      const retry = await this.ask(
        GENERATE_SYSTEM,
        "Corrige le modèle en tenant compte de ces problèmes, puis renvoie le modèle complet :\n- " + problems.join("\n- "),
        GenerateSchema,
        "high",
        [
          { role: "user", content: user },
          { role: "assistant", content: JSON.stringify(out) },
        ],
      );
      const retryModel = toModel(retry);
      if (validateGenerated(retryModel, req.text).length <= problems.length) {
        out = retry;
        model = retryModel;
      }
    }
    return { model, summary: out.summary, questions: out.questions, assumptions: out.assumptions, provider: this.name };
  }

  async assist(req: AssistantRequest): Promise<AssistantResponse> {
    const history: Anthropic.Beta.BetaMessageParam[] = req.history.slice(-8).map((m) => ({ role: m.role, content: m.content }));
    const user = [
      `Modèle actuel (JSON) :\n${JSON.stringify(req.model)}`,
      `Élément sélectionné : ${req.selectedId ?? "aucun"}`,
      req.sourceText ? `Texte initial du processus :\n"""\n${req.sourceText}\n"""` : "",
      `Demande : ${req.instruction}`,
    ]
      .filter(Boolean)
      .join("\n\n");
    const out = await this.ask(ASSIST_SYSTEM, user, AssistSchema, "medium", history);
    return { ...out, provider: this.name };
  }

  async review(req: ReviewRequest): Promise<ReviewResponse> {
    const structural = checkStructure(req.model).map((i) => i.message);
    const user = [
      `Texte initial :\n"""\n${req.sourceText || "(aucun texte fourni)"}\n"""`,
      `Modèle actuel (JSON) :\n${JSON.stringify(req.model)}`,
      structural.length ? `Anomalies structurelles déjà détectées (ne pas répéter) :\n- ${structural.join("\n- ")}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const out = await this.ask(REVIEW_SYSTEM, user, ReviewSchema, "medium");
    return {
      issues: out.issues.map((i, k) => ({ ...i, id: `ai${k + 1}` })),
      provider: this.name,
    };
  }
}
