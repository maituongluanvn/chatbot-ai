import { startI18n } from "@chatbot-ai/i18n";
import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import App from "./App.vue";
import ChatLayout from "./components/ChatLayout.vue";
import { getUser, startGuest } from "./lib/auth";
import AccountPage from "./pages/AccountPage.vue";
import AgentsPage from "./pages/AgentsPage.vue";
import ChatPage from "./pages/ChatPage.vue";
import HomePage from "./pages/HomePage.vue";
import PrivacyPage from "./pages/PrivacyPage.vue";
import ProjectPage from "./pages/ProjectPage.vue";
import ProjectsPage from "./pages/ProjectsPage.vue";
import SignInPage from "./pages/SignInPage.vue";
import TermsPage from "./pages/TermsPage.vue";
import "@chatbot-ai/ui/styles.css";

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/sign-in", component: SignInPage },
    { path: "/terms", component: TermsPage },
    { path: "/privacy", component: PrivacyPage },
    { path: "/account", component: AccountPage },
    {
      path: "/",
      component: ChatLayout,
      children: [
        { path: "", component: HomePage },
        { path: "c/:id", component: ChatPage, props: true },
        // Not /agents: the chat's WebSocket and its proxy use that path.
        { path: "my-agents", component: AgentsPage },
        { path: "projects", component: ProjectsPage },
        { path: "projects/:id", component: ProjectPage, props: true },
      ],
    },
    { path: "/:path(.*)*", redirect: "/" },
  ],
});

/** Pages that need an account. A guest goes to the sign-in page and comes back after. */
const needsAccount = (path: string) =>
  path === "/account" || path === "/my-agents" || path.startsWith("/projects");

// Only decides which page to show. The server checks the session on every request.
router.beforeEach(async (to) => {
  if (to.path === "/terms" || to.path === "/privacy") return true;
  // Offline or a server error: App.vue says so instead of showing the page.
  let user = await getUser().catch(() => undefined);
  // A guest may sign in from any page, and their chats come along.
  if (to.path === "/sign-in") return user && !user.isAnonymous ? "/" : true;
  const signIn = { path: "/sign-in", query: to.path === "/" ? {} : { next: to.path } };
  // Someone new chats at once, as a guest, unless the server refuses one.
  if (user === null && !needsAccount(to.path)) user = await startGuest().catch(() => null);
  if (user === null || (user?.isAnonymous && needsAccount(to.path))) return signIn;
});

// The language is loaded first, so that the wrong one never shows.
startI18n(
  {
    en: () => import("./locales/en").then(({ en }) => en),
    vi: () => import("./locales/vi").then(({ vi }) => vi),
  },
  "title",
).then((i18n) => createApp(App).use(router).use(i18n).mount("#app"));
