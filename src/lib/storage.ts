/**
 * Persistance locale (navigateur). L'interface `ProcessStore` permet de
 * remplacer facilement ce stockage par une API serveur ou une base de données.
 */
export interface Version {
  id: string;
  label: string;
  createdAt: string;
  xml: string;
}

export interface ProcessDoc {
  id: string;
  title: string;
  description: string;
  context: string;
  sourceText: string;
  createdAt: string;
  updatedAt: string;
  /** Dernier état enregistré du diagramme */
  xml: string | null;
  versions: Version[];
}

export interface ProcessStore {
  list(): ProcessDoc[];
  get(id: string): ProcessDoc | null;
  save(doc: ProcessDoc): void;
  remove(id: string): void;
}

const KEY = "pdai.processes.v1";

export const uid = (p = "") => p + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export class LocalStore implements ProcessStore {
  private read(): ProcessDoc[] {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? "[]");
    } catch {
      return [];
    }
  }
  private write(all: ProcessDoc[]) {
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch (e) {
      throw new Error("Stockage du navigateur plein : supprimez d'anciennes versions ou d'anciens processus.");
    }
  }
  list() {
    return this.read().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  get(id: string) {
    return this.read().find((d) => d.id === id) ?? null;
  }
  save(doc: ProcessDoc) {
    const all = this.read().filter((d) => d.id !== doc.id);
    all.push(doc);
    this.write(all);
  }
  remove(id: string) {
    this.write(this.read().filter((d) => d.id !== id));
  }
}

export function newDoc(): ProcessDoc {
  const now = new Date().toISOString();
  return { id: uid("p_"), title: "", description: "", context: "", sourceText: "", createdAt: now, updatedAt: now, xml: null, versions: [] };
}

export const store: ProcessStore = new LocalStore();
