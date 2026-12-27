import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import App from "./App.vue";
import AdminLayout from "./components/AdminLayout.vue";
import AuditPage from "./pages/AuditPage.vue";
import ConnectionPage from "./pages/ConnectionPage.vue";
import LoginPage from "./pages/LoginPage.vue";
import ModelsPage from "./pages/ModelsPage.vue";
import OverviewPage from "./pages/OverviewPage.vue";
import SettingsPage from "./pages/SettingsPage.vue";
import UsagePage from "./pages/UsagePage.vue";
import UsersPage from "./pages/UsersPage.vue";
import "@chatbot-ai/ui/styles.css";

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/login", component: LoginPage },
    {
      path: "/",
      component: AdminLayout,
      redirect: "/overview",
      // The server checks the session. A page without one is sent to /login by lib/api.ts.
      children: [
        { path: "overview", component: OverviewPage },
        { path: "connection", component: ConnectionPage },
        { path: "models", component: ModelsPage },
        { path: "usage", component: UsagePage },
        { path: "users", component: UsersPage },
        { path: "settings", component: SettingsPage },
        { path: "audit", component: AuditPage },
      ],
    },
    { path: "/:path(.*)*", redirect: "/overview" },
  ],
});

createApp(App).use(router).mount("#app");
