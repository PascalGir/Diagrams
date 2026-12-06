import type {
  AssistantRequest,
  AssistantResponse,
  GenerateRequest,
  GenerateResponse,
  ReviewRequest,
  ReviewResponse,
} from "../../shared/process";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Erreur ${res.status}`);
  return data as T;
}

export const api = {
  health: () => fetch("/api/health").then((r) => r.json() as Promise<{ ok: boolean; provider: string }>),
  generate: (req: GenerateRequest) => post<GenerateResponse>("/api/generate", req),
  assist: (req: AssistantRequest) => post<AssistantResponse>("/api/assist", req),
  review: (req: ReviewRequest) => post<ReviewResponse>("/api/review", req),
};
