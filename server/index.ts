import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createProvider, providerForKey, type AIProvider } from "./providers";

const app = express();
app.use(express.json({ limit: "5mb" }));
const provider = createProvider();

const serverHasKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

/** La clé saisie dans l'interface (en-tête X-User-Api-Key) est prioritaire sur la configuration du serveur. */
function pick(req: express.Request): AIProvider {
  const key = req.get("x-user-api-key")?.trim();
  return key ? providerForKey(key) : provider;
}

app.get("/api/health", (req, res) => {
  res.json({ ok: true, provider: pick(req).name, serverHasKey });
});

app.post("/api/check-key", async (req, res) => {
  const key = req.get("x-user-api-key")?.trim();
  if (!key) return void res.status(400).json({ error: "Aucune clé fournie." });
  try {
    await providerForKey(key).check();
    res.json({ ok: true });
  } catch (e: any) {
    const status = e?.status === 401 ? "Clé refusée par l'API Anthropic." : e?.message ?? "Vérification impossible.";
    res.status(400).json({ error: status });
  }
});

const handle =
  (fn: (body: any, p: AIProvider) => Promise<unknown>) =>
  async (req: express.Request, res: express.Response) => {
    try {
      res.json(await fn(req.body, pick(req)));
    } catch (e: any) {
      console.error("[ai]", e);
      res.status(500).json({ error: e?.message ?? "Erreur inattendue" });
    }
  };

app.post(
  "/api/generate",
  handle(async (b, p) => {
    if (!b?.text?.trim()) throw new Error("Le texte du processus est vide.");
    return p.generate(b);
  }),
);
app.post("/api/assist", handle((b, p) => p.assist(b)));
app.post("/api/review", handle((b, p) => p.review(b)));

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`[server] http://localhost:${port} (IA : ${provider.name})`));
