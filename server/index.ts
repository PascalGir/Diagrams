import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createProvider } from "./providers";

const app = express();
app.use(express.json({ limit: "5mb" }));
const provider = createProvider();

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, provider: provider.name });
});

const handle =
  (fn: (body: any) => Promise<unknown>) =>
  async (req: express.Request, res: express.Response) => {
    try {
      res.json(await fn(req.body));
    } catch (e: any) {
      console.error("[ai]", e);
      res.status(500).json({ error: e?.message ?? "Erreur inattendue" });
    }
  };

app.post(
  "/api/generate",
  handle(async (b) => {
    if (!b?.text?.trim()) throw new Error("Le texte du processus est vide.");
    return provider.generate(b);
  }),
);
app.post("/api/assist", handle((b) => provider.assist(b)));
app.post("/api/review", handle((b) => provider.review(b)));

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`[server] http://localhost:${port} (IA : ${provider.name})`));
