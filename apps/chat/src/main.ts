import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import App from "./App.vue";
import ChatLayout from "./components/ChatLayout.vue";
import { getUser } from "./lib/auth";
import AccountPage from "./pages/AccountPage.vue";
import ChatPage from "./pages/ChatPage.vue";
import HomePage from "./pages/HomePage.vue";
import PrivacyPage from "./pages/PrivacyPage.vue";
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
      ],
    },
    { path: "/:path(.*)*", redirect: "/" },
  ],
});

// Only decides which page to show. The server checks the session on every request.
router.beforeEach(async (to) => {
  if (to.path === "/terms" || to.path === "/privacy") return true;
  // Offline or a server error: App.vue says so instead of showing the page.
  const user = await getUser().catch(() => undefined);
  if (to.path === "/sign-in") return user ? "/" : true;
  if (user === null) return { path: "/sign-in", query: to.path === "/" ? {} : { next: to.path } };
});

createApp(App).use(router).mount("#app");
