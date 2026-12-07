import { checkStructure } from "./quality";
import { isActivity, type ProcessModel } from "./process";

/**
 * Contrôle d'un modèle produit par l'IA avant affichage. Renvoie la liste des
 * problèmes (vide si le modèle est acceptable) ; ils sont renvoyés à l'IA
 * pour une seconde tentative.
 */
export function validateGenerated(model: ProcessModel, text: string): string[] {
  const problems: string[] = [];
  const words = text.trim().split(/\s+/).length;
  const acts = model.nodes.filter((n) => isActivity(n.type));
  const verbsHint = (text.match(/\b(puis|ensuite|enfin|après|si|sinon)\b|[.;\n]/gi) ?? []).length;

  if (model.nodes.length === 0) return problems; // cas « questions uniquement »
  if (words > 15 && acts.length <= 1)
    problems.push(`Le texte décrit plusieurs étapes mais le modèle ne contient que ${acts.length} activité : découpe le texte en une activité par action.`);
  if (verbsHint >= 3 && acts.length < Math.min(3, verbsHint))
    problems.push("Le modèle contient trop peu d'activités par rapport au nombre d'étapes et de décisions du texte.");
  for (const n of acts) {
    const w = n.name.split(/\s+/).length;
    if (w > 10 || /\b(puis|ensuite|sinon)\b/i.test(n.name) || n.name.includes(","))
      problems.push(`L'activité « ${n.name.slice(0, 80)}… » regroupe plusieurs actions : un libellé = une seule action de 2 à 8 mots.`);
  }
  if (/\bsi\b/i.test(text) && !model.nodes.some((n) => n.type.endsWith("Gateway")))
    problems.push("Le texte contient une condition (« si … ») mais le modèle n'a aucune passerelle de décision.");
  if (model.lanes.length > 1 && model.nodes.some((n) => !n.lane)) problems.push("Certains éléments ne sont rattachés à aucun couloir.");
  for (const i of checkStructure(model).filter((i) => i.severity === "error")) problems.push(i.message);
  return [...new Set(problems)];
}
