/**
 * Décrire un texte fictif partagé par les tests de compte et des CGU.
 *
 * Ce texte fournit une publication cohérente aux réponses HTTP fictives des scénarios. Son
 * contenu ne doit pas être pris pour un document juridique de l'application ni être
 * utilisé pour publier automatiquement une version réelle.
 */
import type { TermsDocument } from "../features/terms/api";

/**
 * Fournir une version publiée fictive aux doubles HTTP des parcours de compte et de CGU.
 * Cette fixture décrit un contrat de test et ne constitue pas un texte destiné à la publication réelle.
 */
export const TERMS_DOCUMENT: TermsDocument = {
  id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  version: "1.0",
  content: "CGU fictives du carnet.\nChaque compte conserve ses informations.",
  change_summary: "Première publication fictive.",
  requires_acceptance: true,
  revision: 2,
  created_at: "2026-10-16T10:00:00Z",
  updated_at: "2026-10-16T10:00:00Z",
  published_at: "2026-10-16T10:00:00Z",
  publication_number: 1,
};
