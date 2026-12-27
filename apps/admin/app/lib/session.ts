import { type AdminMe, type AdminPermission, can } from "@chatbot-ai/shared/admin";
import { ref } from "vue";
import { fetchMe } from "./api";

/** Who is signed in. The layout loads it before it shows any page. */
export const me = ref<AdminMe | null>(null);

export async function loadMe() {
  me.value = await fetchMe();
}

/** Only hides what the server would refuse. AdminApi checks every request itself. */
export const may = (permission: AdminPermission) =>
  me.value !== null && can(me.value.role, permission);
