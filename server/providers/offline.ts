import { op } from "../../shared/operations";
import { normalizeModel } from "../../shared/normalize";
import { checkStructure } from "../../shared/quality";
import type {
  AssistantRequest,
  AssistantResponse,
  ClarificationQuestion,
  GenerateRequest,
  GenerateResponse,
  NodeType,
  Operation,
  ProcessModel,
  ProcessNode,
  ReviewRequest,
  ReviewResponse,
} from "../../shared/process";
import type { AIProvider } from "./types";

/**
 * Fournisseur « hors ligne » : analyse heuristique simple, sans appel à un modèle.
 * Il sert de mode démonstration quand aucune clé d'API n'est configurée,
 * et de filet de sécurité pour les tests.
 */
const ROLE_WORDS = new Set(
  "responsable drh daf dg pdg manager managers salarié salariés employé employés collaborateur collaborateurs client clients service services rh comptabilité comptable direction directeur directrice demandeur demandeuse validateur système application équipe agent agents gestionnaire assistant assistante fournisseur fournisseurs dsi juridique achats acheteur finance support technicien technicienne commercial commerciaux secrétariat accueil magasin logistique livreur médecin patient infirmier infirmière juriste contrôleur auditeur chef".split(
    " ",
  ),
);
const LINKS = new Set(["de", "des", "du", "d'", "la", "le", "l'"]);
const SYSTEM_HINTS = /\b(système|application|logiciel|automatiquement|outil|erp|crm)\b/i;
const SEND_HINTS = /\b(envoie|transmet|notifie|informe|adresse)\b/i;
const RECEIVE_HINTS = /\b(reçoit|réceptionne)\b/i;

function cap(s: string) {
  s = s.trim().replace(/[.;:,]+$/, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Découpe le texte en étapes : lignes, phrases, listes numérotées (même sur une
 * seule ligne), connecteurs (puis, ensuite, enfin, après…), flèches et
 * énumérations séparées par des virgules. Une clause « sinon » reste attachée
 * à son « si ».
 */
export function splitSentences(text: string): string[] {
  const CONNECTORS =
    /\s*(?:,\s*)?\b(?:puis|ensuite|enfin|après quoi|et après|par la suite|une fois (?:que |qu')?[^,]*? terminée?,?|à la suite)\b,?\s*/gi;
  const parts = text
    .replace(/\r/g, "")
    .replace(/\s+(?=\d{1,2}[.)]\s)/g, "\n") // « 1. … 2. … » sur une seule ligne
    .replace(/\s*(?:→|->|=>)\s*/g, "\n")
    .split(/\n+|(?<=[.;!?])\s+/)
    .flatMap((line) => line.split(CONNECTORS))
    .map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/[\s.;]+$/, "").trim())
    .filter((x) => x.length > 2);

  // Énumération par virgules (« réception de la demande, vérification…, validation… »)
  const expanded = parts.flatMap((p) => {
    if (/^\s*(?:et\s+)?si\b/i.test(p) || /\bsinon\b/i.test(p)) return [p];
    const items = p.split(/\s*,\s*(?:et\s+)?|\s+et\s+(?=(?:le|la|les|l['’])\s*\S+\s+\S+)/i).filter((x) => x.split(/\s+/).length >= 2);
    return items.length >= 3 ? items : [p];
  });

  // « sinon » rattaché au « si » précédent
  const out: string[] = [];
  for (const p of expanded) {
    if (/^sinon\b/i.test(p) && out.length && /^\s*(?:et\s+)?si\b/i.test(out[out.length - 1]) && !/\bsinon\b/i.test(out[out.length - 1]))
      out[out.length - 1] += ", " + p;
    else out.push(p);
  }
  return out;
}

/** « si le stock est suffisant le magasin prépare… » : coupe à l'acteur qui suit la condition. */
function splitConditionWithoutComma(s: string): [string, string] | null {
  const m = s.match(/^(?:et\s+)?si\s+(.+)$/i);
  if (!m) return null;
  const body = m[1];
  const re = /\s(le|la|les|l['’])\s*([\p{L}-]+)/giu;
  let hit: RegExpExecArray | null;
  while ((hit = re.exec(body))) {
    if (hit.index === 0) continue;
    if (ROLE_WORDS.has(hit[2].toLowerCase())) return [body.slice(0, hit.index).trim(), body.slice(hit.index).trim()];
  }
  return null;
}

function detectActor(sentence: string): { actor: string | null; rest: string } {
  // Format conseillé « Acteur : action »
  const colon = sentence.match(/^([^:]{2,40}?)\s*:\s*(.+)$/);
  if (colon && colon[1].trim().split(/\s+/).length <= 4 && !/^(?:et\s+)?si\b/i.test(colon[1]))
    return { actor: cap(colon[1].replace(/^(le|la|les|l['’])\s*/i, "")), rest: colon[2] };
  // « Validation de la demande par le manager »
  const by = sentence.match(/^(.+?)\s+par\s+(?:le|la|les|l['’])\s*([\p{L}-]+(?:\s+[\p{L}-]+)?)\s*$/iu);
  if (by && ROLE_WORDS.has(by[2].split(/\s+/)[0].toLowerCase())) return { actor: cap(by[2]), rest: by[1] };
  return detectActorPrefix(sentence);
}

function detectActorPrefix(sentence: string): { actor: string | null; rest: string } {
  const m = sentence.match(/^(?:ensuite,?\s+|puis,?\s+|enfin,?\s+|alors,?\s+)?(le|la|les|l['’]|un|une)\s*(.+)$/i);
  if (!m) return { actor: null, rest: sentence };
  const tokens = m[2].split(/\s+/);
  const first = tokens[0]?.toLowerCase().replace(/['’]/g, "'");
  if (!first || !ROLE_WORDS.has(first)) return { actor: null, rest: sentence };
  const actor = [tokens[0]];
  let i = 1;
  while (i < tokens.length) {
    const t = tokens[i].toLowerCase();
    if (LINKS.has(t) && tokens[i + 1] && ROLE_WORDS.has(tokens[i + 1].toLowerCase())) {
      actor.push(tokens[i], tokens[i + 1]);
      i += 2;
    } else if (ROLE_WORDS.has(t) || /^(rh|it|informatique|financier|financière|technique|commercial|qualité)$/i.test(t)) {
      actor.push(tokens[i]);
      i++;
    } else break;
  }
  return { actor: cap(actor.join(" ")), rest: tokens.slice(i).join(" ") };
}

function activityType(s: string): NodeType {
  if (SYSTEM_HINTS.test(s)) return "serviceTask";
  if (SEND_HINTS.test(s)) return "sendTask";
  if (RECEIVE_HINTS.test(s)) return "receiveTask";
  return "userTask";
}

function laneId(name: string) {
  return "Lane_" + name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "_");
}

export function heuristicGenerate(req: GenerateRequest): GenerateResponse {
  const sentences = splitSentences(req.text);
  const model: ProcessModel = { title: req.title || "Processus", lanes: [], nodes: [], flows: [], dataObjects: [] };
  const questions: ClarificationQuestion[] = [];
  const assumptions: string[] = ["Mode démonstration (sans IA) : analyse simplifiée du texte, à vérifier."];
  let n = 0;
  let f = 0;
  let lastActor: string | null = null;
  const ensureLane = (actor: string | null) => {
    const name = actor ?? lastActor ?? "Acteur à préciser";
    const id = laneId(name);
    if (!model.lanes.some((l) => l.id === id)) model.lanes.push({ id, name });
    return id;
  };
  const addNode = (type: NodeType, name: string, lane: string | null): ProcessNode => {
    const node: ProcessNode = { id: `${type === "exclusiveGateway" ? "Gw" : type.endsWith("Event") ? "Ev" : "Task"}_${++n}`, type, name, lane, description: null, eventKind: null };
    model.nodes.push(node);
    return node;
  };
  const link = (a: string, b: string, name: string | null = null) => model.flows.push({ id: `Flow_${++f}`, source: a, target: b, name, condition: null });

  // tails = extrémités ouvertes à relier à l'étape suivante (avec libellé éventuel)
  let tails: { id: string; label: string | null }[] = [];
  let lastGateway: ProcessNode | null = null;
  let start: ProcessNode | null = null;

  let startName = "Début";
  let endName = "Fin";
  for (const raw of sentences) {
    const s = raw.trim();
    const marker = s.match(/^(déclencheur|début|départ|fin|résultat)\s*:\s*(.+)$/i);
    if (marker) {
      if (/^(fin|résultat)/i.test(marker[1])) endName = cap(marker[2]);
      else startName = cap(marker[2]);
      continue;
    }
    let cond: string[] | null = s.match(/^(?:et\s+)?si\s+(.+?)(?:,\s*(?:alors\s+)?|\s+alors\s+|\s*:\s*)(.+)$/i);
    if (!cond) {
      const split = splitConditionWithoutComma(s);
      if (split) cond = [s, split[0], split[1]];
    }
    const refusal = s.match(/^(?:en cas de|sinon|dans le cas contraire|si ce n'est pas le cas|en cas d['’]?)\s*(refus|rejet|désaccord|échec|non[- ]conformité|anomalie)?[ ,]*(.*)$/i);
    if (cond) {
      const { actor, rest } = detectActor(cond[2]);
      const laneOfGw = ensureLane(lastActor);
      const gw = addNode("exclusiveGateway", cap(cond[1]) + " ?", laneOfGw);
      for (const t of tails) link(t.id, gw.id, t.label);
      if (!tails.length && !start) {
        start = addNode("startEvent", startName, laneOfGw);
        link(start.id, gw.id);
      }
      const [yes, no] = cond[2].split(/(?:[,;]\s*|\s+)sinon\s*[,:]?\s*/i);
      const yesInfo = detectActor(yes);
      if (actor) lastActor = actor;
      const task = addNode(activityType(rest), cap(yesInfo.actor ? yesInfo.rest : yes), ensureLane(yesInfo.actor ?? actor));
      link(gw.id, task.id, "Oui");
      tails = [{ id: task.id, label: null }];
      if (no) {
        const noInfo = detectActor(no);
        const t2 = addNode(activityType(no), cap(noInfo.actor ? noInfo.rest : no), ensureLane(noInfo.actor));
        link(gw.id, t2.id, "Non");
        tails.push({ id: t2.id, label: null });
      } else {
        tails.push({ id: gw.id, label: "Non" });
        questions.push({ question: `Que se passe-t-il si « ${cond[1]} » n'est pas vérifié ?`, context: s });
      }
      lastGateway = gw;
      continue;
    }
    if (refusal && lastGateway && /^(en cas|sinon|dans le cas|si ce n)/i.test(s)) {
      const body = refusal[2] || s;
      const info = detectActor(body);
      const t = addNode(activityType(body), cap(info.actor ? info.rest : body), ensureLane(info.actor));
      // remplace l'issue « Non » ouverte de la dernière décision
      tails = tails.filter((x) => !(x.id === lastGateway!.id && x.label === "Non"));
      link(lastGateway.id, t.id, "Non");
      const back = /\b(retour|renvo|corrige|modifie|resoumet|recommence)/i.test(body);
      if (back) {
        const target = model.flows.find((fl) => fl.target === lastGateway!.id)?.source;
        if (target) link(t.id, target);
      } else {
        const end = addNode("endEvent", "Fin (" + (refusal[1] ?? "refus") + ")", t.lane);
        link(t.id, end.id);
      }
      continue;
    }
    const { actor, rest } = detectActor(s);
    if (actor) lastActor = actor;
    else if (!lastActor) questions.push({ question: `Qui réalise l'étape « ${cap(s)} » ?`, context: null });
    const lane = ensureLane(actor);
    const task = addNode(activityType(s), cap(actor ? rest : s), lane);
    if (!start) {
      start = addNode("startEvent", startName, lane);
      link(start.id, task.id);
    }
    for (const t of tails) link(t.id, task.id, t.label);
    tails = [{ id: task.id, label: null }];
  }
  if (model.nodes.length) {
    const end = addNode("endEvent", endName, model.nodes.find((x) => x.id === tails[0]?.id)?.lane ?? model.lanes[0]?.id ?? null);
    for (const t of tails) link(t.id, end.id, t.label);
    assumptions.push("Événements de début et de fin ajoutés automatiquement.");
  } else {
    questions.push({ question: "Pouvez-vous décrire les étapes du processus, dans l'ordre, avec les acteurs concernés ?", context: null });
  }
  return {
    model: normalizeModel(model),
    summary: `Analyse simplifiée : ${model.nodes.filter((x) => !x.type.endsWith("Event")).length} étapes, ${model.lanes.length} acteurs.`,
    questions,
    assumptions,
    provider: "offline",
  };
}

export class OfflineProvider implements AIProvider {
  readonly name = "offline";

  async generate(req: GenerateRequest): Promise<GenerateResponse> {
    return heuristicGenerate(req);
  }

  async assist(req: AssistantRequest): Promise<AssistantResponse> {
    const text = req.instruction.trim();
    const model = req.model;
    const sel = model.nodes.find((x) => x.id === req.selectedId) ?? null;
    const ops: Operation[] = [];
    const reply = (r: string, operations: Operation[] = [], questions: string[] = []) => ({ reply: r, operations, questions, provider: this.name });
    const uid = (p: string) => `${p}_${Date.now().toString(36)}`;

    if (/^\s*(vérifie|contrôle|analyse)\b/i.test(text) || /cohérence/i.test(text) && !/^\s*ajoute/i.test(text)) {
      const issues = checkStructure(model);
      return reply(
        issues.length
          ? `J'ai trouvé ${issues.length} anomalie(s) structurelle(s) :\n- ${issues.map((i) => i.message).join("\n- ")}`
          : "Aucune anomalie structurelle détectée.",
        issues.flatMap((i) => i.fix ?? []),
      );
    }
    const laneMatch = text.match(/ajoute(?:r)?\s+(?:un\s+)?(?:couloir|acteur|service)\s+(?:pour\s+(?:le|la|l')\s*)?(.+)$/i);
    if (laneMatch) {
      const name = cap(laneMatch[1]);
      return reply(`J'ajoute le couloir « ${name} ».`, [op({ op: "add_lane", id: laneId(name), name, reason: "Nouvel acteur" })]);
    }
    const move = text.match(/déplace.*(?:couloir|service)\s+(?:du\s+|de\s+la\s+|des\s+|de\s+l')?(.+)$/i);
    if (move) {
      if (!sel) return reply("", [], ["Quel élément faut-il déplacer ? Sélectionnez-le dans le diagramme."]);
      const target = model.lanes.find((l) => l.name.toLowerCase().includes(move[1].toLowerCase().trim()));
      if (!target) return reply("", [], [`Je ne trouve pas de couloir « ${move[1]} ». Faut-il le créer ?`]);
      return reply(`Je déplace « ${sel.name} » dans « ${target.name} ».`, [op({ op: "update_node", id: sel.id, lane: target.id, reason: "Changement d'acteur" })]);
    }
    const rename = text.match(/renomme(?:r)?.*\s+en\s+(.+)$/i);
    if (rename && sel) return reply("Je renomme l'élément sélectionné.", [op({ op: "update_node", id: sel.id, name: cap(rename[1]), reason: "Renommage" })]);
    if (/supprime|retire|enlève/i.test(text) && sel)
      return reply(`Je supprime « ${sel.name} ».`, [op({ op: "remove_node", id: sel.id, reason: "Suppression demandée" })]);
    const add = text.match(/ajoute(?:r)?\s+(?:une\s+)?(?:étape|activité|tâche)\s*(?:de|d'|:)?\s*(.*)$/i);
    if (add) {
      const anchor = sel ?? model.nodes.find((x) => x.type !== "endEvent" && model.flows.some((fl) => fl.source === x.id && model.nodes.find((e) => e.id === fl.target)?.type === "endEvent")) ?? null;
      if (!anchor) return reply("", [], ["Après quelle étape faut-il ajouter cette activité ? Sélectionnez-la dans le diagramme."]);
      const id = uid("Task");
      const name = cap(add[1] || "Nouvelle étape");
      ops.push(op({ op: "add_node", id, type: "userTask", name, lane: anchor.lane, reason: "Nouvelle étape" }));
      for (const fl of model.flows.filter((fl) => fl.source === anchor.id)) {
        ops.push(op({ op: "remove_flow", id: fl.id, reason: "Insertion" }));
        ops.push(op({ op: "add_flow", id: uid("Flow") + "_" + fl.target, source: id, target: fl.target, reason: "Reprise du flux" }));
      }
      ops.push(op({ op: "add_flow", id: uid("Flow_in"), source: anchor.id, target: id, reason: "Insertion après l'étape" }));
      return reply(`J'ajoute « ${name} » après « ${anchor.name} ».`, ops);
    }
    return reply(
      "Le mode démonstration ne comprend que des demandes simples (ajouter une étape, un couloir, renommer, supprimer, déplacer, vérifier). Configurez une clé d'API pour l'assistant complet.",
    );
  }

  async review(_req: ReviewRequest): Promise<ReviewResponse> {
    return { issues: [], provider: this.name };
  }
}
