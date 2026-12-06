import type { QualityIssue } from "../../shared/process";

const SEV: Record<string, string> = { error: "Erreur", warning: "Attention", info: "Info" };

export default function QualityPanel({
  issues,
  aiIssues,
  ran,
  busy,
  onRun,
  onRunAi,
  onFocus,
  onFix,
  onAskAssistant,
  hasSource,
}: {
  issues: QualityIssue[];
  aiIssues: QualityIssue[] | null;
  ran: boolean;
  busy: boolean;
  onRun: () => void;
  onRunAi: () => void;
  onFocus: (i: QualityIssue) => void;
  onFix: (i: QualityIssue) => void;
  onAskAssistant: (i: QualityIssue) => void;
  hasSource: boolean;
}) {
  const all = [...issues, ...(aiIssues ?? [])];
  const counts = { error: 0, warning: 0, info: 0 } as Record<string, number>;
  for (const i of all) counts[i.severity]++;
  return (
    <div className="panel-body">
      <p className="hint">
        Vérifie les étapes sans connexion, les décisions sans issue, les chemins sans fin et les boucles. L'analyse IA compare en plus le diagramme au texte initial.
      </p>
      <div className="row gap wrap">
        <button className="btn primary small" onClick={onRun} type="button">
          Vérifier la structure
        </button>
        <button className="btn ghost small" onClick={onRunAi} disabled={busy || !hasSource} type="button" title={hasSource ? "" : "Aucun texte initial"}>
          {busy ? "Analyse IA…" : "Analyse IA (texte ↔ diagramme)"}
        </button>
      </div>
      {ran && (
        <div className="quality-summary">
          {all.length === 0 ? (
            <span className="badge ok">Aucune anomalie détectée</span>
          ) : (
            <>
              <span className="badge error">{counts.error} erreur(s)</span>
              <span className="badge warning">{counts.warning} avertissement(s)</span>
              <span className="badge">{counts.info} info(s)</span>
            </>
          )}
        </div>
      )}
      <ul className="issues">
        {all.map((i) => (
          <li key={i.id} className={`issue ${i.severity}`}>
            <button className="issue-main" onClick={() => onFocus(i)} type="button">
              <span className={`sev ${i.severity}`}>{SEV[i.severity]}</span>
              <span className="cat">{i.category}</span>
              <span className="msg-text">{i.message}</span>
            </button>
            <div className="row gap">
              {i.fix && i.fix.length > 0 && (
                <button className="btn primary small" onClick={() => onFix(i)} type="button">
                  {i.fixLabel ?? "Corriger"}
                </button>
              )}
              <button className="btn ghost small" onClick={() => onAskAssistant(i)} type="button">
                Demander à l'assistant
              </button>
            </div>
          </li>
        ))}
      </ul>
      {aiIssues && <p className="hint">Analyse IA : {aiIssues.length} remarque(s).</p>}
    </div>
  );
}
