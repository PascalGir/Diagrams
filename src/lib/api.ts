import type {
  AssistantRequest,
  AssistantResponse,
  GenerateRequest,
  GenerateResponse,
  ReviewRequest,
  ReviewResponse,
} from "../../shared/process";

const KEY_STORAGE = "pdai.apiKey";

/** Clé d'API Claude saisie par l'utilisateur, conservée uniquement dans ce navigateur. */
export const apiKey = {
  get: () => localStorage.getItem(KEY_STORAGE) ?? "",
  set: (k: string) => (k ? localStorage.setItem(KEY_STORAGE, k.trim()) : localStorage.removeItem(KEY_STORAGE)),
};

function headers(extra: Record<string, string> = {}, key = apiKey.get()): Record<string, string> {
  return key ? { ...extra, "X-User-Api-Key": key } : extra;
}

async function post<T>(url: string, body: unknown, key?: string): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: headers({ "Content-Type": "application/json" }, key), body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Erreur ${res.status}`);
  return data as T;
}

interface Api {
  health(): Promise<{ ok: boolean; provider: string; serverHasKey: boolean }>;
  checkKey(key: string): Promise<{ ok: boolean }>;
  generate(req: GenerateRequest): Promise<GenerateResponse>;
  assist(req: AssistantRequest): Promise<AssistantResponse>;
  review(req: ReviewRequest): Promise<ReviewResponse>;
}

/** Mode serveur : l'API Express relaie les appels (la clé peut rester côté serveur). */
const serverApi: Api = {
  health: () => fetch("/api/health", { headers: headers() }).then((r) => r.json()),
  checkKey: (key) => post("/api/check-key", {}, key),
  generate: (req) => post("/api/generate", req),
  assist: (req) => post("/api/assist", req),
  review: (req) => post("/api/review", req),
};

/**
 * Mode site statique (ex. GitHub Pages) : pas de serveur, l'IA est appelée
 * directement depuis le navigateur avec la clé saisie par l'utilisateur.
 */
const staticApi: Api = {
  async health() {
    const p = await browserProvider();
    return { ok: true, provider: p.name, serverHasKey: false };
  },
  async checkKey(key) {
    const { AnthropicProvider } = await import("../../server/providers/anthropic");
    try {
      await new AnthropicProvider({ apiKey: key, browser: true }).check();
      return { ok: true };
    } catch (e: any) {
      throw new Error(e?.status === 401 ? "Clé refusée par l'API Anthropic." : e?.message ?? "Vérification impossible.");
    }
  },
  generate: async (req) => {
    if (!req.text?.trim()) throw new Error("Le texte du processus est vide.");
    return (await browserProvider()).generate(req);
  },
  assist: async (req) => (await browserProvider()).assist(req),
  review: async (req) => (await browserProvider()).review(req),
};

async function browserProvider() {
  const key = apiKey.get();
  if (key) {
    const { AnthropicProvider } = await import("../../server/providers/anthropic");
    return new AnthropicProvider({ apiKey: key, browser: true });
  }
  const { OfflineProvider } = await import("../../server/providers/offline");
  return new OfflineProvider();
}

export const isStatic = import.meta.env.VITE_STATIC === "true";
export const api: Api = isStatic ? staticApi : serverApi;
