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

export const api = {
  health: () => fetch("/api/health", { headers: headers() }).then((r) => r.json() as Promise<{ ok: boolean; provider: string; serverHasKey: boolean }>),
  checkKey: (key: string) => post<{ ok: boolean }>("/api/check-key", {}, key),
  generate: (req: GenerateRequest) => post<GenerateResponse>("/api/generate", req),
  assist: (req: AssistantRequest) => post<AssistantResponse>("/api/assist", req),
  review: (req: ReviewRequest) => post<ReviewResponse>("/api/review", req),
};
