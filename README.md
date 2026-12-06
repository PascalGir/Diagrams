# Process Designer AI

Application web qui transforme la description textuelle d'un processus métier en **diagramme BPMN 2.0 éditable**, avec un **assistant IA** pour le modifier en langage naturel.

## Fonctionnalités

| Domaine | Ce qui est livré |
|---|---|
| Interface | 3 espaces : panneau de saisie / assistant / qualité / versions à gauche, éditeur au centre, propriétés à droite. Responsive (panneaux en tiroirs sur tablette et mobile). |
| Saisie | Titre, description, informations complémentaires, texte libre. Import de documents `.txt`, `.md`, `.docx`, `.pdf` (texte) et de diagrammes `.bpmn`. |
| Analyse IA | Début / fin, activités, acteurs (couloirs), décisions et conditions, embranchements, validations, échanges, exceptions et retours en arrière, données d'entrée / sortie. **Les informations manquantes donnent lieu à des questions** au lieu d'étapes inventées ; les réponses permettent de compléter le diagramme. |
| Génération | BPMN 2.0 (événements, tâches typées, passerelles exclusives / parallèles / inclusives, événements intermédiaires, couloirs, objets de données) avec **mise en page automatique** (colonnes par rang, lignes par branche, routage orthogonal des flux, boucles par-dessous). |
| Éditeur | [bpmn-js](https://bpmn.io) traduit en français : ajout, suppression, glisser-déposer, liaison, changement de type, couloirs (ajout, suppression, réordonnancement), annuler / rétablir. Panneau de propriétés : nom, description, type, déclencheur, couloir, issues Oui / Non, conditions. |
| Assistant | Instructions en langage naturel (« ajoute une étape de validation par le responsable », « déplace cette activité dans le couloir informatique »…). L'IA renvoie des **opérations atomiques** appliquées au modèle existant : rien d'autre n'est supprimé, les éléments non concernés gardent leur position. **Aperçu visuel** des ajouts / modifications / suppressions avant application, et annulation possible. |
| Qualité | Contrôles automatiques : éléments non connectés, décisions sans issue ou sans condition, chemins sans fin, boucles sans sortie ou sans décision, libellés manquants. Analyse IA de la cohérence entre le texte initial et le diagramme. Corrections proposées avec aperçu. |
| Sauvegarde | Processus enregistrés dans le navigateur (Ctrl+S), réouverture, **versions nommées** avec restauration. |
| Export | BPMN 2.0 XML (compatible Camunda Modeler, bpmn.io, Bizagi…), SVG, PNG, PDF. |

## En ligne

Version publiée : **https://pascalgir.github.io/Diagrams/** (déployée automatiquement par GitHub Actions à chaque mise à jour de `main`).

Sur cette version statique, il n'y a pas de serveur : l'IA est appelée directement depuis le navigateur avec la clé saisie dans « Clé IA » (conservée dans le navigateur). Sans clé, le mode démonstration s'applique.

Construction locale de la version statique : `VITE_BASE=/Diagrams/ npm run build:static`.

## Démarrage

Prérequis : Node.js 20 ou plus.

```bash
npm install
cp .env.example .env      # puis renseigner ANTHROPIC_API_KEY
npm run dev               # http://localhost:5173
```

La clé peut aussi être **saisie directement sur le site** (bouton « Clé IA ») : elle est conservée dans le navigateur, vérifiée auprès de l'API, puis transmise au serveur à chaque requête IA sans y être stockée.

Sans clé d'API, l'application démarre en **mode démonstration** (`AI_PROVIDER=offline`) : une analyse heuristique simple du texte et un assistant limité à quelques commandes, pour essayer l'éditeur sans IA.

Production : `npm run build && npm start` (le serveur Express sert l'application et l'API sur `PORT`, 8787 par défaut).

Tests : `npm test` (mise en page, aller-retour BPMN XML, opérations, contrôle qualité, mode hors ligne).

## Architecture

```
shared/            Types et logique communs client/serveur
  process.ts       Modèle intermédiaire (couloirs, nœuds, flux, données) et opérations
  operations.ts    Application d'opérations atomiques sur le modèle
  quality.ts       Contrôles structurels
  normalize.ts     Nettoyage des modèles produits par l'IA
server/            API Express (la clé d'API reste côté serveur)
  providers/       Couche IA interchangeable
    types.ts       Interface AIProvider : generate / assist / review
    anthropic.ts   Claude (sorties structurées validées par Zod)
    offline.ts     Mode démonstration sans IA
  prompts.ts       Consignes BPMN et règles « ne pas inventer »
src/               Application React
  model/layout.ts  Mise en page automatique et incrémentale
  model/bpmnXml.ts Modèle ↔ BPMN 2.0 XML (sémantique + DI)
  components/      Éditeur, panneaux, aperçu
  lib/             API, stockage, import, export
```

Le diagramme BPMN dans l'éditeur est la source de vérité : les modifications manuelles y sont conservées. Pour l'IA, il est converti en modèle logique, modifié par opérations, puis remis en page de façon incrémentale.

### Changer de modèle d'IA

- Autre modèle Claude : variable `AI_MODEL` (défaut `claude-opus-5-5`).
- Autre fournisseur : implémenter `AIProvider` (`server/providers/types.ts`) et l'enregistrer dans `server/providers/index.ts`. Les schémas JSON attendus sont dans `server/schemas.ts`.

Le fournisseur Claude active le repli automatique côté serveur (`fallbacks: "default"`) au cas où une requête serait déclinée par les filtres de sécurité.

### Changer de stockage

`src/lib/storage.ts` expose une interface `ProcessStore` ; l'implémentation actuelle utilise `localStorage`. Une implémentation serveur (base de données, multi-utilisateur) peut la remplacer sans toucher au reste.

## Limites connues

- Les éléments BPMN non gérés par le modèle logique (annotations, pools multiples, événements de bordure…) restent éditables à la main, mais une modification par l'assistant ou un réordonnancement de couloirs les retire.
- Le stockage local est propre à chaque navigateur.
