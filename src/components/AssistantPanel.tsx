import { useEffect, useRef, useState } from "react";
import type { Operation } from "../../shared/process";

export interface ChatItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  operations?: Operation[];
  questions?: string[];
  status?: "proposed" | "applied" | "rejected";
  error?: boolean;
}

const SUGGESTIONS = [
  "Ajoute une étape de validation par le responsable après cette étape.",
  "Après cette étape, ajoute une décision avec deux possibilités.",
  "Déplace cette activité dans le couloir du service informatique.",
  "Ajoute une boucle de correction si la demande est refusée.",
  "Vérifie la cohérence globale du processus.",
];

export const OP_LABELS: Record<string, string> = {
  add_node: "Ajouter",
  update_node: "Modifier",
  remove_node: "Supprimer",
  add_flow: "Relier",
  update_flow: "Modifier le flux",
  remove_flow: "Supprimer le flux",
  add_lane: "Ajouter le couloir",
  rename_lane: "Renommer le couloir",
  remove_lane: "Supprimer le couloir",
  add_data_object: "Ajouter la donnée",
  remove_data_object: "Supprimer la donnée",
};

export function describeOp(o: Operation, names: Map<string, string>): string {
  const n = (id: string | null) => (id ? `« ${names.get(id) ?? id} »` : "?");
  switch (o.op) {
    case "add_node":
      return `Ajouter ${o.type} « ${o.name ?? ""} »`;
    case "update_node":
      return `Modifier ${n(o.id)}${o.name ? ` → « ${o.name} »` : ""}${o.lane ? ` (couloir ${n(o.lane)})` : ""}`;
    case "remove_node":
      return `Supprimer ${n(o.id)}`;
    case "add_flow":
      return `Relier ${n(o.source)} → ${n(o.target)}${o.name ? ` [${o.name}]` : ""}`;
    case "update_flow":
      return `Modifier le flux ${o.id}${o.name ? ` → « ${o.name} »` : ""}`;
    case "remove_flow":
      return `Supprimer le flux ${o.id}`;
    case "add_lane":
      return `Ajouter le couloir « ${o.name} »`;
    case "rename_lane":
      return `Renommer ${n(o.id)} → « ${o.name} »`;
    case "remove_lane":
      return `Supprimer le couloir ${n(o.id)}`;
    case "add_data_object":
      return `Ajouter la donnée « ${o.name} » (${o.direction === "output" ? "sortie" : "entrée"} de ${n(o.node)})`;
    case "remove_data_object":
      return `Supprimer la donnée ${n(o.id)}`;
  }
}

export default function AssistantPanel({
  items,
  busy,
  onSend,
  onPreview,
  onUndo,
  canUndo,
  selectedName,
  names,
  hasDiagram,
  prefill,
}: {
  items: ChatItem[];
  busy: boolean;
  onSend: (text: string) => void;
  onPreview: (item: ChatItem) => void;
  onUndo: () => void;
  canUndo: boolean;
  selectedName: string | null;
  names: Map<string, string>;
  hasDiagram: boolean;
  prefill: string | null;
}) {
  const [text, setText] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [items.length, busy]);
  useEffect(() => {
    if (prefill) setText(prefill);
  }, [prefill]);
  const send = () => {
    if (!text.trim() || busy) return;
    onSend(text.trim());
    setText("");
  };
  return (
    <div className="panel-body chat">
      <div className="chat-list" ref={listRef}>
        {items.length === 0 && (
          <div className="chat-empty">
            <p>Décrivez la modification souhaitée. L'assistant propose des changements que vous pouvez visualiser avant de les appliquer.</p>
            {SUGGESTIONS.map((s) => (
              <button key={s} className="chip" onClick={() => setText(s)} disabled={!hasDiagram} type="button">
                {s}
              </button>
            ))}
          </div>
        )}
        {items.map((m) => (
          <div key={m.id} className={`msg ${m.role} ${m.error ? "error" : ""}`}>
            <div className="bubble">{m.content}</div>
            {m.questions && m.questions.length > 0 && (
              <ul className="questions">
                {m.questions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            )}
            {m.operations && m.operations.length > 0 && (
              <div className="ops">
                <ol>
                  {m.operations.map((o, i) => (
                    <li key={i} title={o.reason}>
                      {describeOp(o, names)}
                    </li>
                  ))}
                </ol>
                {m.status === "proposed" && (
                  <button className="btn primary small" onClick={() => onPreview(m)} type="button">
                    Visualiser et appliquer
                  </button>
                )}
                {m.status === "applied" && <span className="badge ok">Appliqué</span>}
                {m.status === "rejected" && <span className="badge">Ignoré</span>}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="msg assistant"><div className="bubble typing">L'assistant réfléchit…</div></div>}
      </div>
      {canUndo && (
        <button className="btn ghost small" onClick={onUndo} type="button">
          Annuler la dernière modification de l'assistant
        </button>
      )}
      <div className="chat-input">
        {selectedName && <div className="context-chip">Élément sélectionné : {selectedName}</div>}
        <textarea
          value={text}
          rows={3}
          placeholder={hasDiagram ? "Ex. Ajoute une étape de validation par le responsable…" : "Générez d'abord un diagramme."}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          disabled={!hasDiagram}
        />
        <button className="btn primary" onClick={send} disabled={busy || !text.trim() || !hasDiagram} type="button">
          Envoyer
        </button>
      </div>
    </div>
  );
}
