<script setup lang="ts">
import {
  ADMIN_ROLES,
  type AdminRole,
  type TeamMember,
  type TeamMemberPassword,
} from "@chatbot-ai/shared/admin";
import {
  Button,
  Card,
  Dialog,
  ErrorNotice,
  Field,
  Input,
  LoadState,
  Select,
} from "@chatbot-ai/ui/components";
import UBadge from "@nuxt/ui/components/Badge.vue";
import { computed, onMounted, ref } from "vue";
import {
  addMember,
  changeMemberRole,
  fetchTeam,
  messageOf,
  removeMember,
  resetMemberPassword,
} from "../lib/api";
import { useLoad } from "../lib/load";
import { ROLES } from "../lib/roles";
import { may, me } from "../lib/session";
import { say } from "../lib/toast";
import PasswordDialog from "./PasswordDialog.vue";

const members = ref<TeamMember[]>([]);

const {
  status,
  error: loadError,
  load,
} = useLoad(async () => {
  members.value = await fetchTeam();
});
onMounted(load);

const roleOptions = computed(() =>
  ADMIN_ROLES.filter((role) => role !== "owner" || may("team.owners")).map((value) => ({
    value,
    label: ROLES[value].label,
  })),
);
const isMe = ({ username }: TeamMember) => username === me.value?.username;
const canChange = ({ role, createdAt }: TeamMember) =>
  createdAt !== null && (role !== "owner" || may("team.owners"));

type Action = "add" | "role" | "password" | "remove";
/** The open dialog. Only "add" has no member. */
const action = ref<Action | null>(null);
const target = ref<TeamMember | null>(null);
const username = ref("");
const role = ref<string>("viewer");
const password = ref("");
const error = ref<string | null>(null);
const isSaving = ref(false);

function ask(next: Action, member: TeamMember | null = null) {
  target.value = member;
  username.value = "";
  role.value = member?.role ?? "viewer";
  password.value = "";
  error.value = null;
  action.value = next;
}

const name = computed(() => target.value?.username ?? "");
const TEXTS = computed(() => ({
  add: { title: "Add a person", confirm: "Add" },
  role: { title: `Change the role of ${name.value}`, confirm: "Save" },
  password: { title: `New password for ${name.value}?`, confirm: "Create password" },
  remove: { title: `Remove ${name.value}?`, confirm: "Remove" },
}));
const hasChange = computed(() => {
  if (action.value === "add") return username.value.trim() !== "";
  return action.value !== "role" || role.value !== target.value?.role;
});

/** Kept only until its dialog closes. The server cannot show it again. */
const created = ref<TeamMemberPassword | null>(null);
const replace = (saved: TeamMember) => {
  members.value = members.value.map((member) => (member.id === saved.id ? saved : member));
};

async function change(kind: Action, member: TeamMember | null) {
  const chosen = role.value as AdminRole;
  if (kind === "add") {
    const added = await addMember({
      username: username.value.trim().toLowerCase(),
      role: chosen,
      password: password.value,
    });
    members.value = [...members.value, added.member];
    return added;
  }
  if (!member) return null;
  if (kind === "password") return resetMemberPassword(member.id, password.value);
  if (kind === "role") {
    replace(await changeMemberRole(member.id, { role: chosen, password: password.value }));
  } else {
    await removeMember(member.id, password.value);
    members.value = members.value.filter(({ id }) => id !== member.id);
  }
  return null;
}

async function submit() {
  if (!action.value) return;
  isSaving.value = true;
  error.value = null;
  try {
    const result = await change(action.value, target.value);
    action.value = null;
    created.value = result;
    if (!result) say("Saved.");
  } catch (cause) {
    error.value = messageOf(cause);
    password.value = "";
  } finally {
    isSaving.value = false;
  }
}
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <p class="text-toned">People who can sign in to this admin site.</p>
    <Button size="sm" :disabled="status !== 'ready'" @click="ask('add')">Add person</Button>
  </div>

  <LoadState :status="status" :error="loadError" @retry="load">
    <ul class="space-y-4">
      <li v-for="member in members" :key="member.id" :aria-label="member.username">
        <Card>
          <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h2 class="font-medium text-highlighted wrap-anywhere">
              {{ member.username }}{{ isMe(member) ? " (you)" : "" }}
            </h2>
            <UBadge color="neutral" variant="subtle" :label="ROLES[member.role].label" />
          </div>
          <p class="text-sm text-toned">
            {{
              member.createdAt === null
                ? "Built in. Its password is set on the server."
                : `Added ${new Date(member.createdAt).toLocaleDateString()}`
            }}
          </p>
          <div v-if="canChange(member)" class="-ml-3 mt-3 flex flex-wrap gap-1">
            <Button v-if="!isMe(member)" variant="ghost" size="sm" @click="ask('role', member)">
              Change role
            </Button>
            <Button variant="ghost" size="sm" @click="ask('password', member)">New password</Button>
            <Button v-if="!isMe(member)" variant="ghost" size="sm" @click="ask('remove', member)">
              Remove
            </Button>
          </div>
        </Card>
      </li>
    </ul>

    <Card class="mt-8">
      <h2 class="mb-3 font-semibold text-highlighted">What each role can do</h2>
      <dl class="divide-y divide-default text-sm">
        <div v-for="key in ADMIN_ROLES" :key="key" class="gap-4 py-2 sm:flex">
          <dt class="w-24 shrink-0 text-default">{{ ROLES[key].label }}</dt>
          <dd class="text-toned">{{ ROLES[key].description }}</dd>
        </div>
      </dl>
    </Card>
  </LoadState>

  <Dialog
    :title="action ? TEXTS[action].title : ''"
    :open="action !== null"
    @close="action = null"
  >
    <form v-if="action" class="space-y-4" @submit.prevent="submit">
      <p v-if="action === 'password'" class="text-toned">
        The old password stops working and they are signed out.
      </p>
      <p v-if="action === 'remove'" class="text-toned">
        They are signed out at once and cannot sign in again.
      </p>
      <Field
        v-if="action === 'add'"
        label="Username"
        hint="3 to 32 letters without accents, digits, dots, dashes or underscores."
      >
        <Input
          v-model="username"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          required
          minlength="3"
          maxlength="32"
          pattern="[A-Za-z0-9][A-Za-z0-9._\-]*"
        />
      </Field>
      <Field
        v-if="action === 'add' || action === 'role'"
        label="Role"
        :hint="ROLES[role as AdminRole].description"
      >
        <Select v-model="role" :options="roleOptions" />
      </Field>
      <Field label="Your password" hint="The one you signed in to this site with.">
        <Input v-model="password" type="password" autocomplete="current-password" />
      </Field>
      <ErrorNotice v-if="error" :message="error" />
      <div class="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" @click="action = null">Cancel</Button>
        <Button type="submit" :disabled="isSaving || !password || !hasChange">
          {{ isSaving ? "Working..." : TEXTS[action].confirm }}
        </Button>
      </div>
    </form>
  </Dialog>

  <PasswordDialog
    :name="created?.member.username ?? ''"
    :password="created?.password ?? null"
    @close="created = null"
  />
</template>
