import { useState } from "react";
import { api, apiKey, isStatic } from "../lib/api";

/** Fenêtre de saisie de la clé d'API Claude, conservée dans le navigateur. */
export default function ApiKeyDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState(apiKey.get());
  const [show, setShow] = useState(false);
  const [state, setState] = useState<{ kind: "idle" | "checking" | "ok" | "error"; text?: string }>({ kind: "idle" });

  const save = async () => {
    const key = value.trim();
    if (!key) {
      apiKey.set("");
      onSaved();
      onClose();
      return;
    }
    setState({ kind: "checking" });
    try {
      await api.checkKey(key);
      apiKey.set(key);
      setState({ kind: "ok", text: "Clé valide et enregistrée." });
      onSaved();
      window.setTimeout(onClose, 700);
    } catch (e: any) {
      setState({ kind: "error", text: e.message });
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Clé d'API Claude" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal small-modal">
        <header>
          <h2>Clé d'API Claude</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fermer" type="button">
            ✕
          </button>
        </header>
        <div className="panel-body">
          <p className="hint">
            Saisissez votre clé d'API Anthropic pour activer la génération, l'assistant et l'analyse par l'IA. Vous pouvez en créer une sur{" "}
            <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">
              console.anthropic.com
            </a>
            .
          </p>
          <label className="field">
            <span>Clé (commence par sk-ant-)</span>
            <div className="row gap">
              <input
                className="grow"
                type={show ? "text" : "password"}
                value={value}
                autoComplete="off"
                spellCheck={false}
                placeholder="sk-ant-…"
                onChange={(e) => {
                  setValue(e.target.value);
                  setState({ kind: "idle" });
                }}
                onKeyDown={(e) => e.key === "Enter" && save()}
                autoFocus
              />
              <button className="btn ghost small" type="button" onClick={() => setShow((s) => !s)}>
                {show ? "Masquer" : "Afficher"}
              </button>
            </div>
          </label>
          {state.text && <p className={`hint ${state.kind === "ok" ? "ok" : "err"}`}>{state.text}</p>}
          <p className="hint">
            {isStatic
              ? "La clé est conservée uniquement dans ce navigateur et envoyée directement à l'API Anthropic. Utilisez de préférence une clé dédiée avec une limite de dépense. Laissez le champ vide pour revenir au mode démonstration."
              : "La clé est conservée uniquement dans ce navigateur et transmise au serveur de l'application à chaque requête IA. Elle n'est jamais enregistrée côté serveur. Laissez le champ vide pour revenir au mode démonstration ou à la clé du serveur."}
          </p>
        </div>
        <footer>
          {apiKey.get() && (
            <button
              className="btn ghost danger"
              type="button"
              onClick={() => {
                apiKey.set("");
                setValue("");
                onSaved();
                onClose();
              }}
            >
              Supprimer la clé
            </button>
          )}
          <button className="btn ghost" onClick={onClose} type="button">
            Annuler
          </button>
          <button className="btn primary" onClick={save} disabled={state.kind === "checking"} type="button">
            {state.kind === "checking" ? "Vérification…" : "Vérifier et enregistrer"}
          </button>
        </footer>
      </div>
    </div>
  );
}
