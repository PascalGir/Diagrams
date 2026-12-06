import { Field } from "./Field";

const TYPE_LABELS: Record<string, string> = {
  "bpmn:Task": "Activité",
  "bpmn:UserTask": "Tâche utilisateur",
  "bpmn:ServiceTask": "Tâche automatique (service)",
  "bpmn:ManualTask": "Tâche manuelle",
  "bpmn:SendTask": "Envoi",
  "bpmn:ReceiveTask": "Réception",
  "bpmn:ScriptTask": "Script",
  "bpmn:BusinessRuleTask": "Règle métier",
  "bpmn:SubProcess": "Sous-processus",
  "bpmn:CallActivity": "Activité d'appel",
  "bpmn:ExclusiveGateway": "Décision exclusive (OU)",
  "bpmn:ParallelGateway": "Passerelle parallèle (ET)",
  "bpmn:InclusiveGateway": "Passerelle inclusive",
  "bpmn:EventBasedGateway": "Passerelle sur événement",
  "bpmn:StartEvent": "Événement de début",
  "bpmn:EndEvent": "Événement de fin",
  "bpmn:IntermediateCatchEvent": "Événement intermédiaire (attente)",
  "bpmn:IntermediateThrowEvent": "Événement intermédiaire (émis)",
  "bpmn:BoundaryEvent": "Événement de bordure",
  "bpmn:SequenceFlow": "Flux de séquence",
  "bpmn:Lane": "Couloir",
  "bpmn:Participant": "Processus (pool)",
  "bpmn:DataObjectReference": "Donnée",
  "bpmn:DataStoreReference": "Stockage de données",
  "bpmn:TextAnnotation": "Annotation",
};

const TASK_TYPES = ["bpmn:Task", "bpmn:UserTask", "bpmn:ServiceTask", "bpmn:ManualTask", "bpmn:SendTask", "bpmn:ReceiveTask", "bpmn:ScriptTask", "bpmn:BusinessRuleTask"];
const GATEWAY_TYPES = ["bpmn:ExclusiveGateway", "bpmn:ParallelGateway", "bpmn:InclusiveGateway", "bpmn:EventBasedGateway"];
const EVENT_DEFS: [string, string][] = [
  ["", "Simple"],
  ["bpmn:MessageEventDefinition", "Message"],
  ["bpmn:TimerEventDefinition", "Minuterie"],
  ["bpmn:SignalEventDefinition", "Signal"],
  ["bpmn:ConditionalEventDefinition", "Conditionnel"],
  ["bpmn:ErrorEventDefinition", "Erreur"],
  ["bpmn:EscalationEventDefinition", "Escalade"],
  ["bpmn:TerminateEventDefinition", "Terminaison"],
];
const ALLOWED_DEFS: Record<string, string[]> = {
  "bpmn:StartEvent": ["", "bpmn:MessageEventDefinition", "bpmn:TimerEventDefinition", "bpmn:SignalEventDefinition", "bpmn:ConditionalEventDefinition"],
  "bpmn:EndEvent": ["", "bpmn:MessageEventDefinition", "bpmn:SignalEventDefinition", "bpmn:ErrorEventDefinition", "bpmn:EscalationEventDefinition", "bpmn:TerminateEventDefinition"],
  "bpmn:IntermediateCatchEvent": ["bpmn:MessageEventDefinition", "bpmn:TimerEventDefinition", "bpmn:SignalEventDefinition", "bpmn:ConditionalEventDefinition"],
  "bpmn:IntermediateThrowEvent": ["", "bpmn:MessageEventDefinition", "bpmn:SignalEventDefinition", "bpmn:EscalationEventDefinition"],
};

function laneOf(element: any): any | null {
  const bo = element.businessObject;
  const parentLane = bo?.lanes?.[0];
  return parentLane ?? null;
}

export default function PropertiesPanel({
  element,
  modeler,
  tick,
  docTitle,
  onTitleChange,
  onMoveToLane,
  onMoveLane,
  stats,
}: {
  element: any | null;
  modeler: any | null;
  tick: number;
  docTitle: string;
  onTitleChange: (t: string) => void;
  onMoveToLane: (nodeId: string, laneId: string) => void;
  onMoveLane: (laneId: string, delta: -1 | 1) => void;
  stats: { nodes: number; flows: number; lanes: number } | null;
}) {
  void tick;
  if (!modeler) return null;
  const modeling = modeler.get("modeling");
  const moddle = modeler.get("moddle");
  const registry = modeler.get("elementRegistry");

  if (!element || element.type === "bpmn:Process" || element.type === "bpmn:Collaboration") {
    return (
      <div className="panel-body">
        <h3>Processus</h3>
        <Field label="Titre" value={docTitle} onCommit={onTitleChange} />
        {stats && (
          <dl className="stats">
            <div>
              <dt>Éléments</dt>
              <dd>{stats.nodes}</dd>
            </div>
            <div>
              <dt>Flux</dt>
              <dd>{stats.flows}</dd>
            </div>
            <div>
              <dt>Couloirs</dt>
              <dd>{stats.lanes}</dd>
            </div>
          </dl>
        )}
        <p className="hint">Sélectionnez un élément du diagramme pour modifier ses propriétés.</p>
        <h4>Raccourcis</h4>
        <ul className="hint small-list">
          <li>Double-clic : renommer</li>
          <li>Suppr : supprimer la sélection</li>
          <li>Ctrl+Z / Ctrl+Y : annuler / rétablir</li>
          <li>Glisser depuis la palette : ajouter</li>
          <li>Menu contextuel (clic sur un élément) : relier, ajouter la suite, changer le type</li>
        </ul>
      </div>
    );
  }

  const bo = element.businessObject;
  const type: string = element.type;
  const label = element.type === "label" ? null : TYPE_LABELS[type] ?? type.replace("bpmn:", "");
  if (element.type === "label") return null;

  const setName = (v: string) => modeling.updateLabel(element, v);
  const documentation = bo.documentation?.[0]?.text ?? "";
  const setDoc = (v: string) =>
    modeling.updateProperties(element, { documentation: v ? [moddle.create("bpmn:Documentation", { text: v })] : [] });
  const replace = (newType: string, eventDefinitionType?: string) => {
    const bpmnReplace = modeler.get("bpmnReplace");
    const target: any = { type: newType };
    if (eventDefinitionType) target.eventDefinitionType = eventDefinitionType;
    const replaced = bpmnReplace.replaceElement(element, target);
    modeler.get("selection").select(replaced);
  };

  const lanes = registry.filter((e: any) => e.type === "bpmn:Lane");
  const isFlowNode = /Task|Gateway|Event|SubProcess|CallActivity/.test(type) && type !== "bpmn:SequenceFlow";
  const isTask = TASK_TYPES.includes(type);
  const isGateway = GATEWAY_TYPES.includes(type);
  const isEvent = /Event$/.test(type) && type !== "bpmn:BoundaryEvent";
  const currentLane = isFlowNode ? laneOf(element) : null;

  return (
    <div className="panel-body">
      <div className="prop-head">
        <span className="type-pill">{label}</span>
        <code>{bo.id}</code>
      </div>

      <Field label={type === "bpmn:Lane" ? "Nom de l'acteur / service" : "Nom"} value={bo.name ?? ""} onCommit={setName} />

      {isFlowNode && <Field label="Description" value={documentation} onCommit={setDoc} multiline placeholder="Détails, règles, durée, outils…" />}

      {isTask && (
        <label className="field">
          <span>Type d'activité</span>
          <select value={type} onChange={(e) => replace(e.target.value)}>
            {TASK_TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
      )}
      {isGateway && (
        <label className="field">
          <span>Type de passerelle</span>
          <select value={type} onChange={(e) => replace(e.target.value)}>
            {GATEWAY_TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
      )}
      {isEvent && ALLOWED_DEFS[type] && (
        <label className="field">
          <span>Déclencheur</span>
          <select
            value={bo.eventDefinitions?.[0]?.$type ?? ""}
            onChange={(e) => replace(type, e.target.value || undefined)}
          >
            {EVENT_DEFS.filter(([k]) => ALLOWED_DEFS[type].includes(k)).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      )}

      {isFlowNode && lanes.length > 0 && (
        <label className="field">
          <span>Couloir (acteur / service)</span>
          <select value={currentLane?.id ?? ""} onChange={(e) => e.target.value && onMoveToLane(bo.id, e.target.value)}>
            {!currentLane && <option value="">—</option>}
            {lanes.map((l: any) => (
              <option key={l.id} value={l.id}>
                {l.businessObject.name || l.id}
              </option>
            ))}
          </select>
        </label>
      )}

      {isGateway && (
        <section>
          <h4>Issues de la décision</h4>
          {element.outgoing.length === 0 && <p className="hint">Aucune issue : reliez la décision à des étapes.</p>}
          {element.outgoing.map((flow: any) => (
            <div key={flow.id} className="outcome">
              <span className="hint">→ {flow.target.businessObject.name || flow.target.id}</span>
              <Field label="Libellé" value={flow.businessObject.name ?? ""} onCommit={(v) => modeling.updateLabel(flow, v)} />
            </div>
          ))}
          {element.outgoing.length === 2 && (
            <button
              className="btn ghost small"
              type="button"
              onClick={() => {
                modeling.updateLabel(element.outgoing[0], "Oui");
                modeling.updateLabel(element.outgoing[1], "Non");
              }}
            >
              Nommer Oui / Non
            </button>
          )}
        </section>
      )}

      {type === "bpmn:SequenceFlow" && (
        <>
          <p className="hint">
            {element.source.businessObject.name || element.source.id} → {element.target.businessObject.name || element.target.id}
          </p>
          {/Gateway/.test(element.source.type) && (
            <div className="row gap">
              <button className="btn ghost small" type="button" onClick={() => modeling.updateLabel(element, "Oui")}>
                Oui
              </button>
              <button className="btn ghost small" type="button" onClick={() => modeling.updateLabel(element, "Non")}>
                Non
              </button>
            </div>
          )}
          <Field
            label="Condition"
            value={bo.conditionExpression?.body ?? ""}
            placeholder="Ex. montant > 1000 €"
            onCommit={(v) =>
              modeling.updateProperties(element, {
                conditionExpression: v ? moddle.create("bpmn:FormalExpression", { body: v }) : undefined,
              })
            }
          />
        </>
      )}

      {type === "bpmn:Lane" && (
        <section>
          <h4>Couloir</h4>
          <div className="row gap wrap">
            <button className="btn ghost small" type="button" onClick={() => modeling.addLane(element, "top")}>
              + Couloir au-dessus
            </button>
            <button className="btn ghost small" type="button" onClick={() => modeling.addLane(element, "bottom")}>
              + Couloir en dessous
            </button>
            <button className="btn ghost small" type="button" onClick={() => onMoveLane(bo.id, -1)}>
              ↑ Monter
            </button>
            <button className="btn ghost small" type="button" onClick={() => onMoveLane(bo.id, 1)}>
              ↓ Descendre
            </button>
            <button className="btn ghost small danger" type="button" onClick={() => modeling.removeElements([element])}>
              Supprimer le couloir
            </button>
          </div>
          <p className="hint">{bo.flowNodeRef?.length ?? 0} élément(s) dans ce couloir.</p>
        </section>
      )}

      {type === "bpmn:Participant" && (
        <section>
          <button className="btn ghost small" type="button" onClick={() => modeling.addLane(element, "bottom")}>
            + Ajouter un couloir
          </button>
        </section>
      )}

      {type !== "bpmn:Participant" && (
        <button className="btn ghost small danger block" type="button" onClick={() => modeling.removeElements([element])}>
          Supprimer l'élément
        </button>
      )}
    </div>
  );
}
