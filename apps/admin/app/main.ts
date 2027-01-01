import { i18n } from "@chatbot-ai/i18n";
import type { AdminPermission } from "@chatbot-ai/shared/admin";
import ui from "@nuxt/ui/vue-plugin";
import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import App from "./App.vue";
import AdminLayout from "./components/AdminLayout.vue";
import ConnectionPage from "./pages/ConnectionPage.vue";
import LoginPage from "./pages/LoginPage.vue";
import LogsPage from "./pages/LogsPage.vue";
import ModelsPage from "./pages/ModelsPage.vue";
import OverviewPage from "./pages/OverviewPage.vue";
import SettingsPage from "./pages/SettingsPage.vue";
import TeamPage from "./pages/TeamPage.vue";
import UsagePage from "./pages/UsagePage.vue";
import UsersPage from "./pages/UsersPage.vue";
import "@chatbot-ai/ui/styles.css";

declare module "vue-router" {
  interface RouteMeta {
    permission?: AdminPermission;
  }
}

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/login", component: LoginPage },
    {
      path: "/",
      component: AdminLayout,
      redirect: "/overview",
      // The server checks the session. A page without one is sent to /login by lib/api.ts.
      // Each page needs the permission in its meta: AdminLayout shows it only with that.
      children: [
        { path: "overview", component: OverviewPage, meta: { permission: "models.view" } },
        {
          path: "connection",
          component: ConnectionPage,
          meta: { permission: "connection.manage" },
        },
        { path: "models", component: ModelsPage, meta: { permission: "models.view" } },
        { path: "usage", component: UsagePage, meta: { permission: "usage.view" } },
        { path: "users", component: UsersPage, meta: { permission: "users.view" } },
        { path: "team", component: TeamPage, meta: { permission: "team.manage" } },
        { path: "settings", component: SettingsPage, meta: { permission: "settings.view" } },
        { path: "logs", component: LogsPage, meta: { permission: "audit.view" } },
        { path: "audit", redirect: "/logs" },
      ],
    },
    { path: "/:path(.*)*", redirect: "/overview" },
  ],
});

// The admin app is in English for now. Its shared components still need their texts.
const app = createApp(App);
app.use(ui);
app.use(router);
app.use(i18n);
app.mount("#app");
