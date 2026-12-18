// Registre des intégrations externes.
// Chaque connecteur est indépendant : en supprimer un ne casse pas le reste de l'application.
// L'extraction publique de métadonnées utilise le serveur ThreadLens. Les connecteurs de plateforme
// nécessitant une authentification restent séparés et sont affichés avec leur vrai statut.

import type { Platform } from '../models';

export type ConnectorStatus = 'active' | 'not-configured' | 'planned';

export interface Connector {
  id: string;
  name: string;
  description: string;
  platforms: Platform[] | 'all';
  status: ConnectorStatus;
}

export const STATUS_LABELS: Record<ConnectorStatus, string> = {
  active: 'Actif',
  'not-configured': 'Non configuré',
  planned: 'Prévu (phase 2)',
};

export const CONNECTORS: Connector[] = [
  {
    id: 'local-url',
    name: "Extraction de métadonnées publiques",
    description:
      "Valide et classe le lien sur l'appareil, puis envoie son URL au serveur ThreadLens pour demander les métadonnées publiques Open Graph, JSON-LD, HTML ou oEmbed. Les notes, tags et collections restent locaux.",
    platforms: 'all',
    status: 'active',
  },
  {
    id: 'official-api',
    name: 'API authentifiées des plateformes',
    description:
      'Les intégrations qui exigent un compte développeur, une clé ou une autorisation privée ne sont pas activées.',
    platforms: ['reddit', 'youtube', 'x', 'facebook', 'instagram', 'tiktok'],
    status: 'not-configured',
  },
  {
    id: 'browser-extension',
    name: 'Extension de navigateur',
    description: "Enregistrer la page en cours en un clic. N'existe pas encore.",
    platforms: 'all',
    status: 'planned',
  },
  {
    id: 'android-share',
    name: 'Partage depuis Android',
    description: 'Reçoit les URL partagées depuis les applications compatibles ou ouvertes avec ThreadLens.',
    platforms: 'all',
    status: 'active',
  },
  {
    id: 'platform-export-import',
    name: "Import d'exports de plateformes",
    description: "Importer les données que tu as exportées toi-même (ex. Snapchat, Reddit). N'existe pas encore.",
    platforms: ['snapchat', 'reddit', 'youtube', 'x', 'facebook', 'instagram', 'tiktok'],
    status: 'planned',
  },
];
