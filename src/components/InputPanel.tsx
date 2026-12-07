import { useRef, useState } from "react";
import type { ClarificationQuestion } from "../../shared/process";
import type { ProcessDoc } from "../lib/storage";
import { readDocument } from "../lib/importDoc";
import { splitSentences } from "../../server/providers/offline";

export interface GenerationInfo {
  summary: string;
  questions: ClarificationQuestion[];
  assumptions: string[];
  provider: string;
}

const EXAMPLE = `Le salarié saisit sa demande de congés dans l'outil RH en précisant les dates.
Le manager reçoit une notification et examine la demande sous 48 heures.
Si le manager approuve la demande, le service RH vérifie le solde de congés ; sinon le manager informe le salarié du refus et le salarié peut modifier sa demande puis la soumettre à nouveau.
Si le solde est suffisant, le service RH enregistre les congés dans le SIRH et le système envoie une confirmation au salarié. Si le solde est insuffisant, le service RH contacte le salarié pour ajuster les dates.
Le processus se termine lorsque les congés sont enregistrés.`;

const TEMPLATE = `Déclencheur : un salarié souhaite poser des congés.
Salarié : saisir la demande de congés dans l'outil RH
Manager : examiner la demande
Si la demande est acceptée : RH : vérifier le solde de congés
Sinon : Manager : informer le salarié du refus
RH : enregistrer les congés
Système : envoyer la confirmation au salarié
Fin : les congés sont enregistrés.`;

export default function InputPanel({
  doc,
  onDocChange,
  onGenerate,
  onImportBpmn,
  busy,
  generation,
  hasDiagram,
}: {
  doc: ProcessDoc;
  onDocChange: (patch: Partial<ProcessDoc>) => void;
  onGenerate: (answers?: { question: string; answer: string }[]) => void;
  onImportBpmn: (xml: string) => void;
  busy: boolean;
  generation: GenerationInfo | null;
  hasDiagram: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const onFile = async (file: File) => {
    try {
      const res = await readDocument(file);
      if (res.kind === "bpmn") {
        onImportBpmn(res.content);
        setImportMsg(`Diagramme « ${file.name} » importé.`);
      } else {
        onDocChange({ sourceText: res.content.trim(), title: doc.title || file.name.replace(/\.[^.]+$/, "") });
        setImportMsg(`Texte extrait de « ${file.name} » (${res.content.length} caractères).`);
      }
    } catch (e: any) {
      setImportMsg("Import impossible : " + (e?.message ?? e));
    }
  };

  const questions = generation?.questions ?? [];
  const answered = questions.map((q, i) => ({ question: q.question, answer: (answers[i] ?? "").trim() })).filter((a) => a.answer);

  return (
    <div className="panel-body">
      <label className="field">
        <span>Titre du processus</span>
        <input value={doc.title} onChange={(e) => onDocChange({ title: e.target.value })} placeholder="Ex. Demande de congés" />
      </label>
      <label className="field">
        <span>Description</span>
        <input value={doc.description} onChange={(e) => onDocChange({ description: e.target.value })} placeholder="Objectif, périmètre…" />
      </label>
      <label className="field">
        <span>Texte décrivant le processus</span>
        <textarea
          className="source-text"
          value={doc.sourceText}
          onChange={(e) => onDocChange({ sourceText: e.target.value })}
          placeholder={"Une étape par ligne, de préférence « Acteur : action ».\nEx.\nClient : passer commande\nCommercial : vérifier le stock\nSi le stock est suffisant : Magasin : préparer la commande\nSinon : Commercial : prévenir le client\nComptabilité : envoyer la facture"}
        />
      </label>
      {doc.sourceText.trim() && (
        <p className="hint">
          {(() => {
            const n = splitSentences(doc.sourceText).length;
            return n <= 1
              ? "⚠ Une seule étape détectée : séparez les étapes (une par ligne, ou avec « puis », « ensuite », des points)."
              : `${n} étapes ou décisions détectées dans le texte.`;
          })()}
        </p>
      )}
      <details className="more format-help">
        <summary>Comment écrire le texte ?</summary>
        <ul>
          <li><strong>Une étape par ligne</strong> (ou par phrase), dans l'ordre chronologique.</li>
          <li>Indiquez <strong>qui</strong> fait l'action : « Manager : valider la demande » ou « Le manager valide la demande ».</li>
          <li>Décisions : « Si … : action » puis « Sinon : action ».</li>
          <li>Exceptions et retours : « En cas de refus, le salarié corrige sa demande ».</li>
          <li>Précisez le déclencheur (début) et le résultat attendu (fin).</li>
          <li>Les textes libres fonctionnent aussi : l'IA posera des questions si quelque chose manque.</li>
        </ul>
        <button className="btn ghost small" type="button" onClick={() => onDocChange({ sourceText: TEMPLATE, title: doc.title || "Demande de congés" })}>
          Insérer un modèle structuré
        </button>
      </details>
      <div className="row gap">
        <button className="btn ghost small" onClick={() => fileRef.current?.click()} type="button">
          Importer un document
        </button>
        {!doc.sourceText && (
          <button className="btn ghost small" type="button" onClick={() => onDocChange({ sourceText: EXAMPLE, title: doc.title || "Demande de congés" })}>
            Exemple
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          hidden
          accept=".txt,.md,.docx,.pdf,.bpmn,.xml"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
            e.target.value = "";
          }}
        />
      </div>
      <p className="hint">Formats : .txt, .md, .docx, .pdf (texte) ou .bpmn (diagramme existant).</p>
      {importMsg && <p className="hint ok">{importMsg}</p>}
      <details className="more">
        <summary>Informations complémentaires</summary>
        <textarea
          value={doc.context}
          onChange={(e) => onDocChange({ context: e.target.value })}
          placeholder="Règles métier, délais, outils utilisés, acteurs, exceptions connues…"
        />
      </details>
      <button className="btn primary block" disabled={busy || !doc.sourceText.trim()} onClick={() => onGenerate()} type="button">
        {busy ? "Analyse en cours…" : hasDiagram ? "Régénérer le diagramme" : "Générer le diagramme"}
      </button>

      {generation && (
        <section className="gen-result">
          <h3>Analyse</h3>
          <p>{generation.summary}</p>
          {generation.assumptions.length > 0 && (
            <>
              <h4>Hypothèses</h4>
              <ul>
                {generation.assumptions.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </>
          )}
          {questions.length > 0 && (
            <>
              <h4>Précisions demandées ({questions.length})</h4>
              <p className="hint">L'IA n'a pas inventé ces éléments. Répondez pour compléter le diagramme.</p>
              {questions.map((q, i) => (
                <label className="field question" key={i}>
                  <span>{q.question}</span>
                  {q.context && <em className="hint">{q.context}</em>}
                  <textarea rows={2} value={answers[i] ?? ""} onChange={(e) => setAnswers({ ...answers, [i]: e.target.value })} />
                </label>
              ))}
              <button className="btn primary block" disabled={busy || answered.length === 0} onClick={() => onGenerate(answered)} type="button">
                Compléter avec mes réponses
              </button>
            </>
          )}
          <p className="hint">Moteur : {generation.provider}</p>
        </section>
      )}
    </div>
  );
}
