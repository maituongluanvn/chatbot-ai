<script setup lang="ts">
import {
  ADMIN_ROLES,
  type AdminRole,
  type TeamMember,
  type TeamMemberPassword,
} from "@chatbot-ai/shared/admin";
import {
  Button,
  Dialog,
  ErrorNotice,
  Field,
  Input,
  LoadState,
  PageHeader,
  Select,
} from "@chatbot-ai/ui/components";
import { computed, onMounted, ref } from "vue";
import {
  addMember,
  changeMemberRole,
  fetchTeam,
  messageOf,
  removeMember,
  resetMemberPassword,
} from "../lib/api";
import { ROLES } from "../lib/roles";
import { may, me } from "../lib/session";
import { say } from "../lib/toast";

const members = ref<TeamMember[]>([]);
const status = ref<"loading" | "ready" | "error">("loading");
const loadError = ref<string | null>(null);

async function load() {
  status.value = "loading";
  try {
    members.value = await fetchTeam();
    status.value = "ready";
  } catch (cause) {
    loadError.value = messageOf(cause);
    status.value = "error";
  }
}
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
const isCopied = ref(false);
async function copy() {
  if (!created.value) return;
  try {
    await navigator.clipboard.writeText(created.value.password);
    isCopied.value = true;
  } catch {
    say("Could not copy. Select the password instead.");
  }
}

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
    isCopied.value = false;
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
  <PageHeader title="Team" description="People who can sign in to this admin site.">
    <Button size="sm" :disabled="status !== 'ready'" @click="ask('add')">Add person</Button>
  </PageHeader>

  <LoadState :status="status" :error="loadError" @retry="load">
    <ul class="space-y-4">
      <li
        v-for="member in members"
        :key="member.id"
        :aria-label="member.username"
        class="rounded-card border border-hairline bg-raised p-4"
      >
        <div class="flex flex-wrap items-baseline justify-between gap-x-4">
          <h2 class="font-medium text-ink wrap-anywhere">
            {{ member.username }}{{ isMe(member) ? " (you)" : "" }}
          </h2>
          <span class="text-sm text-ink">{{ ROLES[member.role].label }}</span>
        </div>
        <p class="text-sm text-ink-muted">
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
      </li>
    </ul>

    <h2 class="mt-8 mb-3 font-medium text-ink">What each role can do</h2>
    <dl class="divide-y divide-hairline text-sm">
      <div v-for="key in ADMIN_ROLES" :key="key" class="gap-4 py-2 sm:flex">
        <dt class="w-24 shrink-0 text-ink">{{ ROLES[key].label }}</dt>
        <dd class="text-ink-muted">{{ ROLES[key].description }}</dd>
      </div>
    </dl>
  </LoadState>

  <Dialog
    :title="action ? TEXTS[action].title : ''"
    :open="action !== null"
    @close="action = null"
  >
    <form v-if="action" class="space-y-4" @submit.prevent="submit">
      <p v-if="action === 'password'" class="text-ink-muted">
        The old password stops working and they are signed out.
      </p>
      <p v-if="action === 'remove'" class="text-ink-muted">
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

  <Dialog
    :title="`Password for ${created?.member.username}`"
    :open="created !== null"
    @close="created = null"
  >
    <div class="space-y-4">
      <p class="text-ink-muted">
        Copy it now and send it to them in a safe way. It is not shown again.
      </p>
      <p class="rounded-lg bg-surface p-3 font-mono text-sm text-ink select-all wrap-anywhere">
        {{ created?.password }}
      </p>
      <div class="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" @click="created = null">Done</Button>
        <Button type="button" @click="copy">{{ isCopied ? "Copied" : "Copy" }}</Button>
      </div>
    </div>
  </Dialog>
</template>
