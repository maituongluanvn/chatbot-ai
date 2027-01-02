<script setup lang="ts">
import {
  type AdminUser,
  type AdminUserPassword,
  MIN_DAILY_TOKENS,
  type UpdateUser,
  type UserKind,
} from "@chatbot-ai/shared/admin";
import {
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  ErrorNotice,
  Field,
  Input,
  Select,
} from "@chatbot-ai/ui/components";
import UBadge from "@nuxt/ui/components/Badge.vue";
import { onMounted, ref } from "vue";
import {
  createUser,
  fetchUsers,
  messageOf,
  patchUser,
  resetUserPassword,
  signOutUser,
} from "../lib/api";
import { number, plural } from "../lib/format";
import { may } from "../lib/session";
import { say } from "../lib/toast";
import PasswordDialog from "./PasswordDialog.vue";

const users = ref<AdminUser[]>([]);
const nextAfter = ref<string | null>(null);
const status = ref<"loading" | "ready" | "error">("loading");
const error = ref<string | null>(null);
const search = ref("");
const kind = ref<UserKind>("all");
const busyId = ref<string | null>(null);

const KINDS = [
  { value: "all", label: "All" },
  { value: "accounts", label: "Accounts" },
  { value: "guests", label: "Guests" },
];

/** A user created since the first page was loaded is already in the list. */
const merge = (shown: AdminUser[], added: AdminUser[]): AdminUser[] => {
  const ids = new Set(shown.map(({ id }) => id));
  return [...shown, ...added.filter(({ id }) => !ids.has(id))];
};

let latest = 0;
async function load(after: string | null = null) {
  const request = ++latest;
  status.value = "loading";
  error.value = null;
  try {
    const page = await fetchUsers(search.value.trim(), after, kind.value);
    if (request !== latest) return;
    users.value = after === null ? page.users : merge(users.value, page.users);
    nextAfter.value = page.nextAfter;
    status.value = "ready";
  } catch (cause) {
    if (request !== latest) return;
    error.value = messageOf(cause);
    status.value = "error";
  }
}
onMounted(() => load());

/** Returns whether it worked. */
async function run(id: string, change: () => Promise<AdminUser>): Promise<boolean> {
  busyId.value = id;
  error.value = null;
  try {
    const saved = await change();
    users.value = users.value.map((user) => (user.id === id ? saved : user));
    say("Saved.");
    return true;
  } catch (cause) {
    error.value = messageOf(cause);
    return false;
  } finally {
    busyId.value = null;
  }
}
const update = (id: string, change: UpdateUser) => run(id, () => patchUser(id, change));

const maySuspend = ({ role }: AdminUser) =>
  may("users.suspend") && (role !== "admin" || may("users.edit"));

const banning = ref<AdminUser | null>(null);
async function ban() {
  const user = banning.value;
  banning.value = null;
  if (user) await update(user.id, { isBanned: true });
}

const signingOut = ref<AdminUser | null>(null);
async function signOutEverywhere() {
  const user = signingOut.value;
  signingOut.value = null;
  if (user) await run(user.id, () => signOutUser(user.id));
}

const limiting = ref<AdminUser | null>(null);
const messages = ref("");
const tokens = ref("");
const openLimits = (user: AdminUser) => {
  limiting.value = user;
  messages.value = String(user.dailyMessages ?? "");
  tokens.value = String(user.dailyTokens ?? "");
};
const toLimit = (value: string) => (value.trim() === "" ? null : Number(value));
async function saveLimits() {
  const user = limiting.value;
  limiting.value = null;
  if (!user) return;
  await update(user.id, {
    dailyMessages: toLimit(messages.value),
    dailyTokens: toLimit(tokens.value),
  });
}

/** Kept only until its dialog closes. */
const created = ref<AdminUserPassword | null>(null);

const isAdding = ref(false);
const username = ref("");
const addError = ref<string | null>(null);
const isSaving = ref(false);
function openAdd() {
  username.value = "";
  addError.value = null;
  isAdding.value = true;
}
async function add() {
  isSaving.value = true;
  addError.value = null;
  try {
    const added = await createUser({ username: username.value.trim().toLowerCase() });
    isAdding.value = false;
    created.value = added;
    users.value = [added.user, ...users.value];
  } catch (cause) {
    addError.value = messageOf(cause);
  } finally {
    isSaving.value = false;
  }
}

const resetting = ref<AdminUser | null>(null);
async function newPassword() {
  const user = resetting.value;
  resetting.value = null;
  if (!user) return;
  await run(user.id, async () => {
    const result = await resetUserPassword(user.id);
    created.value = result;
    return result.user;
  });
}

const usage = ({ messagesToday, dailyMessages, tokensToday, dailyTokens }: AdminUser) => {
  const of = (limit: number | null) => (limit === null ? "" : ` of ${number(limit)}`);
  return `${plural(messagesToday, "message")}${of(dailyMessages)}, ${number(tokensToday)}${of(dailyTokens)} tokens`;
};
const statusLabel = ({ isBanned, role, isGuest }: AdminUser) =>
  isBanned ? "Banned" : role === "admin" ? "Admin" : isGuest ? "Guest" : "User";
const statusColor = (user: AdminUser): "error" | "primary" | "neutral" =>
  user.isBanned ? "error" : user.role === "admin" ? "primary" : "neutral";
// Nuxt UI's light subtle badges for error and primary are too light for 4.5:1.
const statusClass = (user: AdminUser) =>
  user.isBanned
    ? "text-error-700 dark:text-error-400"
    : user.role === "admin"
      ? "text-primary-700 dark:text-primary-400"
      : undefined;
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <p class="text-toned">People who chat. The admin role here does not open this site.</p>
    <Button v-if="may('users.edit')" size="sm" @click="openAdd">Create account</Button>
  </div>
  <form
    role="search"
    class="mb-4 flex flex-wrap items-end gap-3 sm:flex-nowrap"
    @submit.prevent="load()"
  >
    <div class="min-w-0 flex-1">
      <Input v-model="search" type="search" placeholder="Name or email" aria-label="Search users" />
    </div>
    <Field label="Show" class="w-full sm:w-40">
      <Select v-model="kind" :options="KINDS" @update:model-value="load()" />
    </Field>
    <Button type="submit" variant="secondary">Search</Button>
  </form>

  <ErrorNotice
    v-if="error"
    :message="error"
    :can-retry="status === 'error'"
    class="mb-4"
    @retry="load()"
  />
  <p v-if="status === 'ready' && users.length === 0" class="text-toned">No users found</p>

  <ul class="space-y-4">
    <li v-for="user in users" :key="user.id" :aria-label="user.name">
      <Card>
        <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 class="font-medium text-highlighted wrap-anywhere">{{ user.name }}</h2>
          <UBadge
            :color="statusColor(user)"
            variant="subtle"
            :label="statusLabel(user)"
            :class="statusClass(user)"
          />
        </div>
        <p class="text-sm text-toned wrap-anywhere">
          {{ user.username ? "Signs in with a username and password" : user.email }}
        </p>
        <dl class="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div>
            <dt class="text-toned">Today</dt>
            <dd class="text-default">{{ usage(user) }}</dd>
          </div>
          <div>
            <dt class="text-toned">Joined</dt>
            <dd class="text-default">
              {{ new Date(user.createdAt).toLocaleDateString() }},
              {{ plural(user.sessions, "active session") }}
            </dd>
          </div>
        </dl>
        <div class="-ml-3 mt-3 flex flex-wrap gap-1">
          <Button
            v-if="may('users.edit')"
            variant="ghost"
            size="sm"
            :disabled="busyId !== null"
            @click="openLimits(user)"
          >
            Limits
          </Button>
          <Button
            v-if="may('users.edit') && user.username"
            variant="ghost"
            size="sm"
            :disabled="busyId !== null"
            @click="resetting = user"
          >
            New password
          </Button>
          <Button
            v-if="maySuspend(user)"
            variant="ghost"
            size="sm"
            :disabled="busyId !== null || user.sessions === 0"
            @click="signingOut = user"
          >
            Sign out everywhere
          </Button>
          <Button
            v-if="may('users.edit') && !user.isGuest"
            variant="ghost"
            size="sm"
            :disabled="busyId !== null"
            @click="update(user.id, { role: user.role === 'admin' ? 'user' : 'admin' })"
          >
            {{ user.role === "admin" ? "Remove admin role" : "Make admin" }}
          </Button>
          <Button
            v-if="maySuspend(user)"
            variant="ghost"
            size="sm"
            :disabled="busyId !== null"
            @click="user.isBanned ? update(user.id, { isBanned: false }) : (banning = user)"
          >
            {{ user.isBanned ? "Unban" : "Ban" }}
          </Button>
        </div>
      </Card>
    </li>
  </ul>

  <p v-if="status === 'loading'" role="status" class="mt-4 text-toned">Loading...</p>
  <Button
    v-if="status === 'ready' && nextAfter !== null"
    variant="secondary"
    size="sm"
    class="mt-4"
    @click="load(nextAfter)"
  >
    Show more
  </Button>

  <ConfirmDialog
    :title="`Ban ${banning?.name}?`"
    :open="banning !== null"
    confirm-label="Ban"
    @close="banning = null"
    @confirm="ban"
  >
    <p>They are signed out at once and cannot sign in or send messages.</p>
  </ConfirmDialog>
  <ConfirmDialog
    :title="`Sign out ${signingOut?.name} everywhere?`"
    :open="signingOut !== null"
    confirm-label="Sign out"
    @close="signingOut = null"
    @confirm="signOutEverywhere"
  >
    <p>All their sessions end now. They can sign in again.</p>
  </ConfirmDialog>

  <Dialog :title="`Limits of ${limiting?.name}`" :open="limiting !== null" @close="limiting = null">
    <form class="space-y-4" @submit.prevent="saveLimits">
      <Field label="Messages a day" hint="Leave it empty to use the limit in Settings.">
        <Input v-model="messages" type="number" min="0" max="100000" step="1" />
      </Field>
      <Field label="Tokens a day" hint="Leave it empty to use the limit in Settings.">
        <Input
          v-model="tokens"
          type="number"
          :min="MIN_DAILY_TOKENS"
          max="1000000000"
          step="1"
        />
      </Field>
      <div class="flex justify-end gap-2">
        <Button type="button" variant="ghost" @click="limiting = null">Cancel</Button>
        <Button type="submit">Save</Button>
      </div>
    </form>
  </Dialog>

  <Dialog title="Create account" :open="isAdding" @close="isAdding = false">
    <form class="space-y-4" @submit.prevent="add">
      <p class="text-toned">
        For someone without a Google or GitHub sign-in. It opens the chat site only.
      </p>
      <Field label="Username" hint="3 to 30 letters without accents, digits, dots or underscores.">
        <Input
          v-model="username"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          required
          minlength="3"
          maxlength="30"
          pattern="[A-Za-z0-9._]+"
        />
      </Field>
      <ErrorNotice v-if="addError" :message="addError" />
      <div class="flex justify-end gap-2">
        <Button type="button" variant="ghost" @click="isAdding = false">Cancel</Button>
        <Button type="submit" :disabled="isSaving || !username.trim()">
          {{ isSaving ? "Working..." : "Create" }}
        </Button>
      </div>
    </form>
  </Dialog>
  <ConfirmDialog
    :title="`New password for ${resetting?.name}?`"
    :open="resetting !== null"
    confirm-label="Create password"
    @close="resetting = null"
    @confirm="newPassword"
  >
    <p>The old password stops working and their sessions end now.</p>
  </ConfirmDialog>
  <PasswordDialog
    :name="created?.user.name ?? ''"
    :password="created?.password ?? null"
    @close="created = null"
  />
</template>
