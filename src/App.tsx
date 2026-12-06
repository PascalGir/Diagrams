import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyOperations, op } from "../shared/operations";
import { checkStructure } from "../shared/quality";
import type { Operation, ProcessModel, QualityIssue } from "../shared/process";
import ApiKeyDialog from "./components/ApiKeyDialog";
import AssistantPanel, { describeOp, type ChatItem } from "./components/AssistantPanel";
import Editor, { type EditorHandle } from "./components/Editor";
import InputPanel, { type GenerationInfo } from "./components/InputPanel";
import PreviewViewer from "./components/PreviewViewer";
import PropertiesPanel from "./components/PropertiesPanel";
import QualityPanel from "./components/QualityPanel";
import VersionsPanel from "./components/VersionsPanel";
import { api, apiKey } from "./lib/api";
import { download, fileName, svgToPdf, svgToPng } from "./lib/export";
import { newDoc, store, uid, type ProcessDoc, type Version } from "./lib/storage";
import { fromBpmnXml, toBpmnXml } from "./model/bpmnXml";
import { autoLayout, incrementalLayout } from "./model/layout";

type Tab = "input" | "assistant" | "quality" | "versions";

interface Preview {
  title: string;
  xml: string;
  added: string[];
  changed: string[];
  removed: string[];
  lines: string[];
  errors: string[];
  onApply: () => void;
  onCancel?: () => void;
}

export default function App() {
  const editor = useRef<EditorHandle>(null);
  const [doc, setDoc] = useState<ProcessDoc>(() => {
    const last = store.list()[0];
    return last ?? newDoc();
  });
  const [docs, setDocs] = useState<ProcessDoc[]>(() => store.list());
  const [hasDiagram, setHasDiagram] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<any>(null);
  const [tick, setTick] = useState(0);
  const [tab, setTab] = useState<Tab>("input");
  const [generation, setGeneration] = useState<GenerationInfo | null>(null);
  const [busy, setBusy] = useState<null | "generate" | "assist" | "review">(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [provider, setProvider] = useState<string>("…");
  const [keyOpen, setKeyOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [chat, setChat] = useState<ChatItem[]>([]);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [issues, setIssues] = useState<QualityIssue[]>([]);
  const [aiIssues, setAiIssues] = useState<QualityIssue[] | null>(null);
  const [qualityRan, setQualityRan] = useState(false);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [stats, setStats] = useState<{ nodes: number; flows: number; lanes: number } | null>(null);
  const [prefill, setPrefill] = useState<string | null>(null);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  const suppressDirty = useRef(false);

  const notify = useCallback((text: string, error = false) => {
    setToast({ text, error });
    window.setTimeout(() => setToast((t) => (t?.text === text ? null : t)), error ? 6000 : 3000);
  }, []);

  const refreshProvider = useCallback(() => {
    api
      .health()
      .then((h) => setProvider(h.provider))
      .catch(() => setProvider("serveur indisponible"));
  }, []);

  useEffect(() => {
    refreshProvider();
    if (window.innerWidth < 1100) setRightOpen(false);
    if (window.innerWidth < 760) setLeftOpen(false);
  }, []);

  // Chargement initial du dernier processus
  useEffect(() => {
    if (doc.xml) loadXml(doc.xml).catch(() => undefined);
    else editor.current?.importXml(EMPTY_XML).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  /** Met à jour les noms (pour l'assistant) et les statistiques à partir du diagramme courant. */
  const refreshIndex = useCallback(async () => {
    if (!editor.current) return;
    const xml = await editor.current.saveXml();
    const { model } = await fromBpmnXml(xml);
    const m = new Map<string, string>();
    for (const n of model.nodes) m.set(n.id, n.name || n.id);
    for (const l of model.lanes) m.set(l.id, l.name || l.id);
    setNames(m);
    setStats({ nodes: model.nodes.length, flows: model.flows.length, lanes: model.lanes.length });
    return model;
  }, []);

  const loadXml = async (xml: string, fit = true) => {
    suppressDirty.current = true;
    await editor.current!.importXml(xml, { fit });
    suppressDirty.current = false;
    setHasDiagram(true);
    await refreshIndex();
  };

  const currentDiagram = async () => fromBpmnXml(await editor.current!.saveXml());

  const onChange = useCallback(() => {
    if (!suppressDirty.current) {
      setDirty(true);
      setHasDiagram(true);
    }
    setTick((t) => t + 1);
    refreshIndex();
  }, [refreshIndex]);

  const onSelect = useCallback((el: any) => {
    setSelected(el);
    setTick((t) => t + 1);
    if (el && window.innerWidth >= 760 && window.innerWidth < 1100) setRightOpen(true);
  }, []);

  const patchDoc = (patch: Partial<ProcessDoc>) => setDoc((d) => ({ ...d, ...patch }));

  // ---------- Génération ----------
  const generate = async (answers?: { question: string; answer: string }[]) => {
    if (hasDiagram && dirty && !answers && !window.confirm("Régénérer le diagramme remplacera le diagramme actuel et ses modifications. Continuer ?")) return;
    setBusy("generate");
    try {
      const res = await api.generate({ title: doc.title, description: doc.description, context: doc.context, text: doc.sourceText, answers });
      setGeneration({ summary: res.summary, questions: res.questions, assumptions: res.assumptions, provider: res.provider });
      if (res.model.nodes.length) {
        const xml = toBpmnXml(res.model, autoLayout(res.model));
        await loadXml(xml);
        setDirty(true);
        if (!doc.title && res.model.title) patchDoc({ title: res.model.title });
        setIssues([]);
        setAiIssues(null);
        setQualityRan(false);
        notify(res.questions.length ? `Diagramme généré. ${res.questions.length} précision(s) demandée(s).` : "Diagramme généré.");
      } else {
        notify("Le texte ne suffit pas pour générer un diagramme : répondez aux questions.", true);
      }
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      setBusy(null);
    }
  };

  // ---------- Application d'opérations avec aperçu ----------
  const proposeOperations = async (ops: Operation[], title: string, onDone?: (applied: boolean) => void) => {
    const { model, hints } = await currentDiagram();
    const res = applyOperations(model, ops);
    const layout = incrementalLayout(res.model, hints);
    const xml = toBpmnXml(res.model, layout);
    const nameMap = new Map<string, string>();
    for (const n of [...model.nodes, ...res.model.nodes]) nameMap.set(n.id, n.name || n.id);
    for (const l of [...model.lanes, ...res.model.lanes]) nameMap.set(l.id, l.name || l.id);
    setPreview({
      title,
      xml,
      added: [...res.added],
      changed: [...res.changed],
      removed: [...res.removed].map((id) => nameMap.get(id) ?? id),
      lines: ops.map((o) => describeOp(o, nameMap)),
      errors: res.errors,
      onApply: async () => {
        const before = await editor.current!.saveXml();
        setUndoStack((s) => [...s.slice(-19), before]);
        await loadXml(xml, false);
        setDirty(true);
        editor.current!.highlight([...res.added, ...res.changed], "pd-added");
        window.setTimeout(() => editor.current?.highlight([], "pd-added"), 4000);
        setPreview(null);
        onDone?.(true);
      },
      onCancel: () => {
        setPreview(null);
        onDone?.(false);
      },
    });
  };

  /** Transformation directe (sans aperçu) : réordonner les couloirs, changer de couloir… */
  const transform = async (fn: (m: ProcessModel) => ProcessModel) => {
    const { model, hints } = await currentDiagram();
    const next = fn(model);
    const before = await editor.current!.saveXml();
    setUndoStack((s) => [...s.slice(-19), before]);
    await loadXml(toBpmnXml(next, incrementalLayout(next, hints)), false);
    setDirty(true);
  };

  const moveToLane = (nodeId: string, laneId: string) =>
    transform((m) => applyOperations(m, [op({ op: "update_node", id: nodeId, lane: laneId })]).model).then(() => editor.current?.select(nodeId));

  const moveLane = (laneId: string, delta: -1 | 1) =>
    transform((m) => {
      const i = m.lanes.findIndex((l) => l.id === laneId);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= m.lanes.length) return m;
      const lanes = [...m.lanes];
      [lanes[i], lanes[j]] = [lanes[j], lanes[i]];
      return { ...m, lanes };
    }).then(() => editor.current?.select(laneId));

  const undoAssistant = async () => {
    const prev = undoStack[undoStack.length - 1];
    if (!prev) return;
    setUndoStack((s) => s.slice(0, -1));
    await loadXml(prev, false);
    setDirty(true);
    notify("Modification annulée.");
  };

  // ---------- Assistant ----------
  const sendToAssistant = async (text: string) => {
    const userItem: ChatItem = { id: uid("m"), role: "user", content: text };
    setChat((c) => [...c, userItem]);
    setBusy("assist");
    try {
      const { model } = await currentDiagram();
      const history = chat.slice(-8).map((m) => ({ role: m.role, content: m.content }));
      const res = await api.assist({
        instruction: text,
        model,
        selectedId: selected?.businessObject?.id ?? null,
        history,
        sourceText: doc.sourceText,
      });
      const item: ChatItem = {
        id: uid("m"),
        role: "assistant",
        content: res.reply || (res.questions.length ? "J'ai besoin de précisions :" : "Rien à modifier."),
        operations: res.operations,
        questions: res.questions,
        status: res.operations.length ? "proposed" : undefined,
      };
      setChat((c) => [...c, item]);
      if (res.operations.length) previewChat(item);
    } catch (e: any) {
      setChat((c) => [...c, { id: uid("m"), role: "assistant", content: e.message, error: true }]);
    } finally {
      setBusy(null);
    }
  };

  const previewChat = (item: ChatItem) =>
    proposeOperations(item.operations ?? [], "Modifications proposées par l'assistant", (applied) =>
      setChat((c) => c.map((m) => (m.id === item.id ? { ...m, status: applied ? "applied" : "rejected" } : m))),
    );

  // ---------- Qualité ----------
  const runQuality = async () => {
    const { model } = await currentDiagram();
    const found = checkStructure(model);
    setIssues(found);
    setQualityRan(true);
    editor.current?.highlight(found.filter((i) => i.severity === "error").flatMap((i) => i.elementIds), "pd-error");
  };
  const runAiReview = async () => {
    setBusy("review");
    try {
      const { model } = await currentDiagram();
      await runQuality();
      const res = await api.review({ model, sourceText: doc.sourceText });
      setAiIssues(res.issues);
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      setBusy(null);
    }
  };

  // ---------- Sauvegarde / versions ----------
  const persist = (d: ProcessDoc) => {
    try {
      store.save(d);
      setDocs(store.list());
      return true;
    } catch (e: any) {
      notify(e.message, true);
      return false;
    }
  };
  const save = async () => {
    const xml = hasDiagram ? await editor.current!.saveXml() : null;
    const d = { ...doc, xml, updatedAt: new Date().toISOString() };
    if (persist(d)) {
      setDoc(d);
      setDirty(false);
      notify("Processus enregistré.");
    }
  };
  const createVersion = async (label: string) => {
    if (!hasDiagram) return notify("Aucun diagramme à versionner.", true);
    const xml = await editor.current!.saveXml();
    const now = new Date().toISOString();
    const d = { ...doc, xml, updatedAt: now, versions: [...doc.versions, { id: uid("v_"), label, createdAt: now, xml }] };
    if (persist(d)) {
      setDoc(d);
      setDirty(false);
      notify(`Version « ${label} » créée.`);
    }
  };
  const restoreVersion = async (v: Version) => {
    if (dirty && !window.confirm("Les modifications non enregistrées seront perdues. Restaurer cette version ?")) return;
    await loadXml(v.xml);
    setDirty(true);
    notify(`Version « ${v.label} » restaurée (pensez à enregistrer).`);
  };
  const deleteVersion = (v: Version) => {
    if (!window.confirm(`Supprimer la version « ${v.label} » ?`)) return;
    const d = { ...doc, versions: doc.versions.filter((x) => x.id !== v.id) };
    if (persist(d)) setDoc(d);
  };
  const resetWorkspace = (d: ProcessDoc) => {
    setDoc(d);
    setGeneration(null);
    setChat([]);
    setUndoStack([]);
    setIssues([]);
    setAiIssues(null);
    setQualityRan(false);
    setSelected(null);
    setDirty(false);
  };
  const openDoc = async (d: ProcessDoc) => {
    if (dirty && !window.confirm("Les modifications non enregistrées seront perdues. Continuer ?")) return;
    resetWorkspace(d);
    if (d.xml) await loadXml(d.xml);
    else {
      await editor.current!.importXml(EMPTY_XML);
      setHasDiagram(false);
    }
  };
  const newProcess = async () => {
    if (dirty && !window.confirm("Les modifications non enregistrées seront perdues. Continuer ?")) return;
    resetWorkspace(newDoc());
    await editor.current!.importXml(EMPTY_XML);
    setHasDiagram(false);
    setTab("input");
  };
  const deleteDoc = (d: ProcessDoc) => {
    if (!window.confirm(`Supprimer définitivement « ${d.title || "Sans titre"} » et ses versions ?`)) return;
    store.remove(d.id);
    setDocs(store.list());
    if (d.id === doc.id) newProcess();
  };

  // ---------- Exports ----------
  const exportAs = async (kind: "bpmn" | "svg" | "png" | "pdf") => {
    setExportOpen(false);
    if (!hasDiagram) return notify("Aucun diagramme à exporter.", true);
    try {
      const title = doc.title || "Processus";
      if (kind === "bpmn") download(fileName(title, "bpmn"), await editor.current!.saveXml(), "application/xml");
      if (kind === "svg") download(fileName(title, "svg"), await editor.current!.saveSvg(), "image/svg+xml");
      if (kind === "png") download(fileName(title, "png"), (await svgToPng(await editor.current!.saveSvg(), 2)).blob);
      if (kind === "pdf") {
        const sub = `${doc.description ? doc.description + " · " : ""}Exporté le ${new Date().toLocaleDateString("fr-FR")}`;
        download(fileName(title, "pdf"), await svgToPdf(await editor.current!.saveSvg(), title, sub));
      }
    } catch (e: any) {
      notify(e.message, true);
    }
  };

  const changeTitle = (t: string) => {
    patchDoc({ title: t });
    const m = editor.current?.modeler();
    const participant = m?.get("elementRegistry").filter((e: any) => e.type === "bpmn:Participant")[0];
    if (participant) m.get("modeling").updateLabel(participant, t);
  };

  // Raccourci Ctrl+S
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const selectedName = selected ? selected.businessObject?.name || selected.businessObject?.id : null;
  const errorCount = useMemo(() => issues.filter((i) => i.severity === "error").length, [issues]);

  return (
    <div className={`app ${leftOpen ? "left-open" : ""} ${rightOpen ? "right-open" : ""}`}>
      <header className="topbar">
        <div className="brand">
          <button className="icon-btn" onClick={() => setLeftOpen((o) => !o)} aria-label="Afficher le panneau de saisie" type="button">
            ☰
          </button>
          <span className="logo">◆</span>
          <span className="brand-name">Process Designer AI</span>
        </div>
        <input className="doc-title" value={doc.title} placeholder="Processus sans titre" onChange={(e) => patchDoc({ title: e.target.value })} onBlur={(e) => changeTitle(e.target.value)} aria-label="Titre du processus" />
        <div className="actions">
          <button className="btn ghost small key-btn" onClick={() => setKeyOpen(true)} type="button" title="Clé d'API Claude">
            <span className={`dot ${provider.startsWith("anthropic") ? "on" : ""}`} />
            <span className="hide-mobile">Clé IA</span>
          </button>
          <span className={`save-state ${dirty ? "dirty" : ""}`}>{dirty ? "Non enregistré" : "Enregistré"}</span>
          <button className="btn ghost small hide-mobile" onClick={newProcess} type="button">
            Nouveau
          </button>
          <button className="btn primary small" onClick={save} type="button">
            Enregistrer
          </button>
          <div className="dropdown">
            <button className="btn ghost small" onClick={() => setExportOpen((o) => !o)} type="button" aria-expanded={exportOpen}>
              Exporter ▾
            </button>
            {exportOpen && (
              <div className="menu" onMouseLeave={() => setExportOpen(false)}>
                <button onClick={() => exportAs("bpmn")} type="button">BPMN 2.0 (XML)</button>
                <button onClick={() => exportAs("pdf")} type="button">PDF</button>
                <button onClick={() => exportAs("png")} type="button">PNG</button>
                <button onClick={() => exportAs("svg")} type="button">SVG</button>
              </div>
            )}
          </div>
          <button className="icon-btn" onClick={() => setRightOpen((o) => !o)} aria-label="Afficher les propriétés" type="button">
            ⚙
          </button>
        </div>
      </header>

      <aside className="left">
        <nav className="tabs" role="tablist">
          {(
            [
              ["input", "Saisie"],
              ["assistant", "Assistant"],
              ["quality", errorCount ? `Qualité (${errorCount})` : "Qualité"],
              ["versions", "Versions"],
            ] as [Tab, string][]
          ).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => setTab(k)} type="button">
              {l}
            </button>
          ))}
        </nav>
        <div hidden={tab !== "input"} className="tab-content">
          {provider === "offline" && (
            <div className="panel-body" style={{ paddingBottom: 0 }}>
              <div className="demo-banner">
                Mode démonstration : l'analyse est simplifiée et l'assistant limité. Saisissez votre clé d'API Claude pour utiliser l'IA.
                <button className="btn primary small" onClick={() => setKeyOpen(true)} type="button">
                  Saisir ma clé d'API
                </button>
              </div>
            </div>
          )}
          <InputPanel
            doc={doc}
            onDocChange={patchDoc}
            onGenerate={generate}
            onImportBpmn={async (xml) => {
              try {
                await loadXml(xml);
                setDirty(true);
                const { model } = await fromBpmnXml(xml);
                if (!doc.title && model.title) patchDoc({ title: model.title });
              } catch (e: any) {
                notify("Fichier BPMN invalide : " + e.message, true);
              }
            }}
            busy={busy === "generate"}
            generation={generation}
            hasDiagram={hasDiagram}
          />
        </div>
        <div hidden={tab !== "assistant"} className="tab-content">
          <AssistantPanel
            items={chat}
            busy={busy === "assist"}
            onSend={sendToAssistant}
            onPreview={previewChat}
            onUndo={undoAssistant}
            canUndo={undoStack.length > 0}
            selectedName={selectedName}
            names={names}
            hasDiagram={hasDiagram}
            prefill={prefill}
          />
        </div>
        <div hidden={tab !== "quality"} className="tab-content">
          <QualityPanel
            issues={issues}
            aiIssues={aiIssues}
            ran={qualityRan}
            busy={busy === "review"}
            onRun={runQuality}
            onRunAi={runAiReview}
            hasSource={!!doc.sourceText.trim()}
            onFocus={(i) => {
              editor.current?.highlight(i.elementIds, "pd-highlight");
              if (i.elementIds[0]) editor.current?.select(i.elementIds[0]);
            }}
            onFix={(i) => proposeOperations(i.fix ?? [], i.fixLabel ?? "Correction proposée", (applied) => applied && runQuality())}
            onAskAssistant={(i) => {
              setPrefill(`Corrige cette anomalie : ${i.message}`);
              setTab("assistant");
            }}
          />
        </div>
        <div hidden={tab !== "versions"} className="tab-content">
          <VersionsPanel
            doc={doc}
            docs={docs}
            dirty={dirty}
            onSave={save}
            onCreateVersion={createVersion}
            onRestore={restoreVersion}
            onDeleteVersion={deleteVersion}
            onOpen={openDoc}
            onDelete={deleteDoc}
            onNew={newProcess}
          />
        </div>
        <footer className="provider">Moteur IA : {provider === "offline" ? "démonstration (sans IA)" : provider}</footer>
      </aside>

      <main className="center">
        <div className="canvas-tools">
          <button className="icon-btn" onClick={() => editor.current?.undo()} title="Annuler (Ctrl+Z)" aria-label="Annuler" type="button">
            ↶
          </button>
          <button className="icon-btn" onClick={() => editor.current?.redo()} title="Rétablir (Ctrl+Y)" aria-label="Rétablir" type="button">
            ↷
          </button>
          <span className="sep" />
          <button className="icon-btn" onClick={() => editor.current?.zoom(0.2)} aria-label="Zoom avant" type="button">
            +
          </button>
          <button className="icon-btn" onClick={() => editor.current?.zoom(-0.2)} aria-label="Zoom arrière" type="button">
            −
          </button>
          <button className="icon-btn" onClick={() => editor.current?.fit()} title="Ajuster à l'écran" aria-label="Ajuster à l'écran" type="button">
            ⤢
          </button>
        </div>
        <Editor ref={editor} onChange={onChange} onSelect={onSelect} />
        {!hasDiagram && (
          <div className="empty-state">
            <h2>Du texte au diagramme BPMN</h2>
            <p>Décrivez votre processus dans le panneau de gauche, puis cliquez sur « Générer le diagramme ». Vous pourrez ensuite le modifier librement, à la souris ou avec l'assistant.</p>
            <p className="hint">Vous pouvez aussi importer un fichier .bpmn ou dessiner directement avec la palette.</p>
          </div>
        )}
        {busy === "generate" && (
          <div className="overlay">
            <div className="spinner" />
            <p>Analyse du texte et construction du diagramme…</p>
          </div>
        )}
      </main>

      <aside className="right">
        <div className="panel-title">
          Propriétés
          <button className="icon-btn close-mobile" onClick={() => setRightOpen(false)} aria-label="Fermer" type="button">
            ✕
          </button>
        </div>
        <PropertiesPanel
          element={selected}
          modeler={editor.current?.modeler() ?? null}
          tick={tick}
          docTitle={doc.title}
          onTitleChange={changeTitle}
          onMoveToLane={moveToLane}
          onMoveLane={moveLane}
          stats={hasDiagram ? stats : null}
        />
      </aside>

      {preview && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={preview.title}>
          <div className="modal">
            <header>
              <h2>{preview.title}</h2>
              <div className="legend">
                <span className="lg added">Ajouté</span>
                <span className="lg changed">Modifié</span>
              </div>
            </header>
            <div className="modal-body">
              <PreviewViewer xml={preview.xml} added={preview.added} changed={preview.changed} />
              <div className="modal-side">
                <h4>Changements</h4>
                <ol>
                  {preview.lines.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ol>
                {preview.removed.length > 0 && (
                  <>
                    <h4>Éléments supprimés</h4>
                    <ul className="removed">
                      {preview.removed.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </>
                )}
                {preview.errors.length > 0 && (
                  <>
                    <h4>Opérations ignorées</h4>
                    <ul className="hint">
                      {preview.errors.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </>
                )}
                <p className="hint">Les éléments non concernés conservent leur position.</p>
              </div>
            </div>
            <footer>
              <button className="btn ghost" onClick={() => (preview.onCancel ? preview.onCancel() : setPreview(null))} type="button">
                Ignorer
              </button>
              <button className="btn primary" onClick={preview.onApply} type="button">
                Appliquer
              </button>
            </footer>
          </div>
        </div>
      )}

      {keyOpen && (
        <ApiKeyDialog
          onClose={() => setKeyOpen(false)}
          onSaved={() => {
            refreshProvider();
            notify(apiKey.get() ? "Clé d'API enregistrée : l'IA Claude est activée." : "Clé d'API supprimée.");
          }}
        />
      )}

      {toast && <div className={`toast ${toast.error ? "error" : ""}`} role="status">{toast.text}</div>}
    </div>
  );
}

const EMPTY_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" id="Definitions_empty" targetNamespace="http://bpmn.io/schema/bpmn">
<bpmn:process id="Process_1" isExecutable="false" />
<bpmndi:BPMNDiagram id="BPMNDiagram_1"><bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1" /></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
