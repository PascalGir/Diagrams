import { useState } from "react";
import type { ProcessDoc, Version } from "../lib/storage";

const fmt = (iso: string) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

export default function VersionsPanel({
  doc,
  docs,
  dirty,
  onSave,
  onCreateVersion,
  onRestore,
  onDeleteVersion,
  onOpen,
  onDelete,
  onNew,
}: {
  doc: ProcessDoc;
  docs: ProcessDoc[];
  dirty: boolean;
  onSave: () => void;
  onCreateVersion: (label: string) => void;
  onRestore: (v: Version) => void;
  onDeleteVersion: (v: Version) => void;
  onOpen: (d: ProcessDoc) => void;
  onDelete: (d: ProcessDoc) => void;
  onNew: () => void;
}) {
  const [label, setLabel] = useState("");
  return (
    <div className="panel-body">
      <section>
        <h3>Processus courant</h3>
        <p className="hint">{dirty ? "Modifications non enregistrées." : `Enregistré le ${fmt(doc.updatedAt)}.`}</p>
        <button className="btn primary small" onClick={onSave} type="button">
          Enregistrer
        </button>
      </section>
      <section>
        <h3>Versions ({doc.versions.length})</h3>
        <div className="row gap">
          <input className="grow" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Nom de la version (ex. Validée par la DRH)" />
          <button
            className="btn ghost small"
            onClick={() => {
              onCreateVersion(label.trim() || `Version ${doc.versions.length + 1}`);
              setLabel("");
            }}
            type="button"
          >
            Créer
          </button>
        </div>
        <ul className="list">
          {[...doc.versions].reverse().map((v) => (
            <li key={v.id}>
              <div>
                <strong>{v.label}</strong>
                <span className="hint">{fmt(v.createdAt)}</span>
              </div>
              <div className="row gap">
                <button className="btn ghost small" onClick={() => onRestore(v)} type="button">
                  Restaurer
                </button>
                <button className="btn ghost small danger" onClick={() => onDeleteVersion(v)} type="button" aria-label="Supprimer la version">
                  ✕
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <div className="row space">
          <h3>Mes processus ({docs.length})</h3>
          <button className="btn ghost small" onClick={onNew} type="button">
            + Nouveau
          </button>
        </div>
        <ul className="list">
          {docs.map((d) => (
            <li key={d.id} className={d.id === doc.id ? "current" : ""}>
              <div>
                <strong>{d.title || "Sans titre"}</strong>
                <span className="hint">
                  {fmt(d.updatedAt)} · {d.versions.length} version(s)
                </span>
              </div>
              <div className="row gap">
                {d.id !== doc.id && (
                  <button className="btn ghost small" onClick={() => onOpen(d)} type="button">
                    Ouvrir
                  </button>
                )}
                <button className="btn ghost small danger" onClick={() => onDelete(d)} type="button" aria-label="Supprimer le processus">
                  ✕
                </button>
              </div>
            </li>
          ))}
        </ul>
        <p className="hint">Les processus sont enregistrés dans ce navigateur.</p>
      </section>
    </div>
  );
}
