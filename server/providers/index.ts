import { AnthropicProvider } from "./anthropic";
import { OfflineProvider } from "./offline";
import type { AIProvider } from "./types";

/** Choisit le fournisseur selon AI_PROVIDER (anthropic | offline). */
export function createProvider(): AIProvider {
  const wanted = (process.env.AI_PROVIDER || "").toLowerCase();
  const hasKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
  if (wanted === "offline") return new OfflineProvider();
  if (wanted === "anthropic" || hasKey) {
    if (!hasKey) console.warn("[ai] AI_PROVIDER=anthropic sans clé : l'authentification de l'environnement sera utilisée si elle existe.");
    return new AnthropicProvider();
  }
  console.warn("[ai] Aucune clé d'API : mode démonstration hors ligne.");
  return new OfflineProvider();
}
export type { AIProvider };

/** Fournisseur utilisant la clé saisie par l'utilisateur dans l'interface. */
export function providerForKey(apiKey: string): AnthropicProvider {
  return new AnthropicProvider({ apiKey });
}
export { AnthropicProvider };
