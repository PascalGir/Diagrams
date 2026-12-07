import { describe, expect, it } from "vitest";
import { heuristicGenerate } from "../server/providers/offline";
import { checkStructure } from "../shared/quality";
import { validateGenerated } from "../shared/validate";

const gen = (text: string) => heuristicGenerate({ title: "t", description: "", context: "", text }).model;
const activities = (m: ReturnType<typeof gen>) => m.nodes.filter((n) => !n.type.endsWith("Event") && !n.type.endsWith("Gateway"));

describe("découpage du texte (mode démonstration)", () => {
  it("texte d'un seul tenant avec puis / ensuite / si / sinon", () => {
    const m = gen(
      "le client passe commande puis le commercial vérifie le stock ensuite si le stock est suffisant le magasin prépare la commande sinon le commercial prévient le client enfin la comptabilité facture",
    );
    expect(activities(m).length).toBe(5);
    expect(m.nodes.filter((n) => n.type === "exclusiveGateway")).toHaveLength(1);
    expect(m.lanes.map((l) => l.name)).toEqual(expect.arrayContaining(["Client", "Commercial", "Magasin", "Comptabilité"]));
    expect(checkStructure(m).filter((i) => i.severity === "error")).toEqual([]);
  });

  it("énumération par virgules et « par le … »", () => {
    const m = gen("Réception de la demande, vérification par le manager, validation par la DRH, envoi de la confirmation au salarié");
    expect(activities(m).length).toBe(4);
    expect(m.lanes.map((l) => l.name)).toEqual(expect.arrayContaining(["Manager", "DRH"]));
  });

  it("liste numérotée sur une seule ligne", () => {
    const m = gen("1. Le client envoie une réclamation 2. Le support analyse la réclamation 3. Si fondée, le support rembourse le client 4. Clôture du dossier");
    expect(activities(m).map((n) => n.name)).toEqual(["Envoie une réclamation", "Analyse la réclamation", "Rembourse le client", "Clôture du dossier"]);
  });

  it("format conseillé « Acteur : action »", () => {
    const m = gen(`Salarié : saisir la demande de congés
Manager : examiner la demande
Si la demande est acceptée : RH : enregistrer les congés
Sinon : Manager : informer le salarié du refus
RH : envoyer la confirmation`);
    expect(m.lanes.map((l) => l.name)).toEqual(expect.arrayContaining(["Salarié", "Manager", "RH"]));
    expect(activities(m).map((n) => n.name)).toContain("Saisir la demande de congés");
    expect(m.flows.some((f) => f.name === "Oui")).toBe(true);
    expect(m.flows.some((f) => f.name === "Non")).toBe(true);
  });
});

describe("validation d'un modèle généré", () => {
  it("rejette un modèle à une seule case", () => {
    const m = {
      title: "t",
      lanes: [],
      nodes: [
        { id: "S", type: "startEvent" as const, name: "", lane: null, description: null, eventKind: null },
        { id: "T", type: "task" as const, name: "Le client commande puis le commercial vérifie le stock puis le magasin prépare", lane: null, description: null, eventKind: null },
        { id: "E", type: "endEvent" as const, name: "", lane: null, description: null, eventKind: null },
      ],
      flows: [
        { id: "f1", source: "S", target: "T", name: null, condition: null },
        { id: "f2", source: "T", target: "E", name: null, condition: null },
      ],
      dataObjects: [],
    };
    const problems = validateGenerated(m, "Le client commande puis le commercial vérifie le stock puis le magasin prépare la commande et la comptabilité facture.");
    expect(problems.length).toBeGreaterThan(0);
  });
});

describe("modèle structuré de l'interface", () => {
  it("déclencheur et fin deviennent les événements", () => {
    const m = gen(`Déclencheur : un salarié souhaite poser des congés.
Salarié : saisir la demande de congés dans l'outil RH
Manager : examiner la demande
Si la demande est acceptée : RH : vérifier le solde de congés
Sinon : Manager : informer le salarié du refus
RH : enregistrer les congés
Système : envoyer la confirmation au salarié
Fin : les congés sont enregistrés.`);
    expect(m.nodes.find((n) => n.type === "startEvent")!.name).toBe("Un salarié souhaite poser des congés");
    expect(m.nodes.find((n) => n.type === "endEvent")!.name).toBe("Les congés sont enregistrés");
    expect(activities(m)).toHaveLength(6);
    expect(m.lanes.map((l) => l.name)).toEqual(expect.arrayContaining(["Salarié", "Manager", "RH", "Système"]));
    expect(checkStructure(m).filter((i) => i.severity === "error")).toEqual([]);
  });
});
