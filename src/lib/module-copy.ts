import type { ModuleId } from "@/core/modules/common";

/** UI copy for each module's AI chat. The database strings are the editor's original ones. */
export interface ChatCopy {
  intro: string;
  suggestions: string[];
  placeholder: string;
  inputLabel: string;
}

export const CHAT_COPY: Record<ModuleId, ChatCopy> = {
  database: {
    intro:
      "Describe what you need in plain English. The AI proposes changes; nothing touches your schema until you apply them.",
    suggestions: [
      "Build a blog with posts, comments and tags",
      "Add phone and avatar_url to users",
      "Users have many addresses",
      "Add soft delete to every table",
    ],
    placeholder: "e.g. Add a reviews table linked to products and users",
    inputLabel: "Describe a schema change",
  },
  requirements: {
    intro:
      "Describe your app idea. The AI drafts the name, features, roles and user stories; nothing changes until you apply it.",
    suggestions: [
      "A booking app for a hair salon",
      "An online store for handmade jewellery",
      "Write user stories for every feature",
      "Mark the nice-to-have features as later",
    ],
    placeholder: "e.g. A marketplace where tutors offer lessons to students",
    inputLabel: "Describe your app or a requirements change",
  },
  backend: {
    intro: "Describe the API you need. The AI drafts endpoints, permissions, jobs and settings for you to review.",
    suggestions: [
      "Generate CRUD endpoints for every table",
      "Only admins can delete products",
      "Send a reminder email every night",
      "Use JWT authentication",
    ],
    placeholder: "e.g. Add an endpoint to cancel an order",
    inputLabel: "Describe a backend change",
  },
  frontend: {
    intro: "Describe the screens of your app. The AI drafts pages, layouts, navigation and data needs for review.",
    suggestions: [
      "Create a page for every MVP feature",
      "Add a dashboard for admins",
      "Put Home, Products and Cart in the main menu",
      "Add a checkout page that loads the cart",
    ],
    placeholder: "e.g. Add a settings page for signed-in users",
    inputLabel: "Describe a frontend change",
  },
  design: {
    intro: "Describe the look you want. The AI picks colours, fonts and shapes; you see a live preview before applying.",
    suggestions: [
      "Calm and trustworthy, for a health app",
      "Playful with rounded corners",
      "Dark, minimal, developer tool",
      "Make the primary colour green",
    ],
    placeholder: "e.g. Warm colours and a serif heading font",
    inputLabel: "Describe a design change",
  },
};
