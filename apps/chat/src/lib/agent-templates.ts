import type { CreateAgent, Topic } from "@chatbot-ai/shared";

/**
 * Ready-made agents to start from. They only fill the new-agent form: the user saves the result
 * as an agent of their own, which the server checks like any other.
 */
interface AgentTemplate {
  id: string;
  icon: Topic;
  name: string;
  description: string;
  instructions: string;
  starters: string[];
}

// Keys written out in full, so the catalog test finds each one.
export const AGENT_TEMPLATES: AgentTemplate[] = [
  {
    id: "developer",
    icon: "code",
    name: "agentTemplates.developerName",
    description: "agentTemplates.developerDescription",
    instructions: "agentTemplates.developerInstructions",
    starters: [
      "agentTemplates.developerStarter1",
      "agentTemplates.developerStarter2",
      "agentTemplates.developerStarter3",
    ],
  },
  {
    id: "marketing",
    icon: "idea",
    name: "agentTemplates.marketingName",
    description: "agentTemplates.marketingDescription",
    instructions: "agentTemplates.marketingInstructions",
    starters: [
      "agentTemplates.marketingStarter1",
      "agentTemplates.marketingStarter2",
      "agentTemplates.marketingStarter3",
    ],
  },
  {
    id: "teacher",
    icon: "learning",
    name: "agentTemplates.teacherName",
    description: "agentTemplates.teacherDescription",
    instructions: "agentTemplates.teacherInstructions",
    starters: [
      "agentTemplates.teacherStarter1",
      "agentTemplates.teacherStarter2",
      "agentTemplates.teacherStarter3",
    ],
  },
  {
    id: "support",
    icon: "chat",
    name: "agentTemplates.supportName",
    description: "agentTemplates.supportDescription",
    instructions: "agentTemplates.supportInstructions",
    starters: [
      "agentTemplates.supportStarter1",
      "agentTemplates.supportStarter2",
      "agentTemplates.supportStarter3",
    ],
  },
];

/** The template in the user's language, as the fields of a new agent. */
export const fromTemplate = (template: AgentTemplate, t: (key: string) => string): CreateAgent => ({
  name: t(template.name),
  icon: template.icon,
  description: t(template.description),
  instructions: t(template.instructions),
  starters: template.starters.map((key) => t(key)),
  modelId: null,
});
