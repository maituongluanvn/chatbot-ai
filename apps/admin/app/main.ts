import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import App from "./App.vue";
import AuditPage from "./pages/AuditPage.vue";
import ModelsPage from "./pages/ModelsPage.vue";
import SettingsPage from "./pages/SettingsPage.vue";
import "@chatbot-ai/ui/styles.css";

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/models", component: ModelsPage },
    { path: "/settings", component: SettingsPage },
    { path: "/audit", component: AuditPage },
    { path: "/:path(.*)*", redirect: "/models" },
  ],
});

createApp(App).use(router).mount("#app");
