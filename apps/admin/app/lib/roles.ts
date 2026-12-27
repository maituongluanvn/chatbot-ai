import type { AdminRole } from "@chatbot-ai/shared/admin";

export const ROLES: Record<AdminRole, { label: string; description: string }> = {
  owner: {
    label: "Owner",
    description: "Everything, with the AI Gateway connection and other owners.",
  },
  admin: {
    label: "Admin",
    description: "Runs the site: models, settings, users, the audit log and the team.",
  },
  support: {
    label: "Support",
    description: "Finds, bans and signs out users. Sees models, usage and settings.",
  },
  viewer: {
    label: "Viewer",
    description: "Sees models, usage and settings, and changes nothing.",
  },
};
