<script setup lang="ts">
import { type AdminUser, MIN_DAILY_TOKENS, type UpdateUser } from "@chatbot-ai/shared/admin";
import { Button, Dialog, Field, Input } from "@chatbot-ai/ui/components";
import { onMounted, ref } from "vue";
import { fetchUsers, messageOf, patchUser, signOutUser } from "../lib/api";
import { number, plural } from "../lib/format";

const users = ref<AdminUser[]>([]);
const nextAfter = ref<string | null>(null);
const status = ref<"loading" | "ready" | "error">("loading");
const error = ref<string | null>(null);
const search = ref("");
const busyId = ref<string | null>(null);

let latest = 0;
async function load(after: string | null = null) {
  const request = ++latest;
  status.value = "loading";
  error.value = null;
  try {
    const page = await fetchUsers(search.value.trim(), after);
    if (request !== latest) return;
    users.value = after === null ? page.users : [...users.value, ...page.users];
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
    return true;
  } catch (cause) {
    error.value = messageOf(cause);
    return false;
  } finally {
    busyId.value = null;
  }
}
const update = (id: string, change: UpdateUser) => run(id, () => patchUser(id, change));

const banning = ref<AdminUser | null>(null);
async function ban() {
  const user = banning.value;
  banning.value = null;
  if (user) await update(user.id, { isBanned: true });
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

const usage = ({ messagesToday, dailyMessages, tokensToday, dailyTokens }: AdminUser) => {
  const of = (limit: number | null) => (limit === null ? "" : ` of ${number(limit)}`);
  return `${plural(messagesToday, "message")}${of(dailyMessages)}, ${number(tokensToday)}${of(dailyTokens)} tokens`;
};
</script>

<template>
  <h2 class="mb-4 text-lg font-medium text-ink">Users</h2>
  <form role="search" class="mb-4 flex gap-3" @submit.prevent="load()">
    <Input v-model="search" type="search" placeholder="Name or email" aria-label="Search users" />
    <Button type="submit" variant="secondary">Search</Button>
  </form>

  <div v-if="error" role="alert" class="mb-4 rounded-card border border-danger p-4">
    <p class="text-danger">{{ error }}</p>
    <Button v-if="status === 'error'" variant="secondary" size="sm" class="mt-3" @click="load()">
      Try again
    </Button>
  </div>
  <p v-if="status === 'ready' && users.length === 0" class="text-ink-muted">No users found</p>

  <ul class="space-y-4">
    <li
      v-for="user in users"
      :key="user.id"
      :aria-label="user.name"
      class="rounded-card border border-hairline bg-raised p-4"
    >
      <div class="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 class="font-medium text-ink wrap-anywhere">{{ user.name }}</h3>
        <span class="text-sm" :class="user.isBanned ? 'text-danger' : 'text-ink'">
          {{ user.isBanned ? "Banned" : user.role === "admin" ? "Admin" : "User" }}
        </span>
      </div>
      <p class="text-sm text-ink-muted wrap-anywhere">{{ user.email }}</p>
      <dl class="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt class="text-ink-muted">Today</dt>
          <dd class="text-ink">{{ usage(user) }}</dd>
        </div>
        <div>
          <dt class="text-ink-muted">Joined</dt>
          <dd class="text-ink">
            {{ new Date(user.createdAt).toLocaleDateString() }},
            {{ plural(user.sessions, "active session") }}
          </dd>
        </div>
      </dl>
      <div class="-ml-3 mt-3 flex flex-wrap gap-1">
        <Button variant="ghost" size="sm" :disabled="busyId !== null" @click="openLimits(user)">
          Limits
        </Button>
        <Button
          variant="ghost"
          size="sm"
          :disabled="busyId !== null || user.sessions === 0"
          @click="run(user.id, () => signOutUser(user.id))"
        >
          Sign out everywhere
        </Button>
        <Button
          variant="ghost"
          size="sm"
          :disabled="busyId !== null"
          @click="update(user.id, { role: user.role === 'admin' ? 'user' : 'admin' })"
        >
          {{ user.role === "admin" ? "Remove admin role" : "Make admin" }}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          :disabled="busyId !== null"
          @click="user.isBanned ? update(user.id, { isBanned: false }) : (banning = user)"
        >
          {{ user.isBanned ? "Unban" : "Ban" }}
        </Button>
      </div>
    </li>
  </ul>

  <p v-if="status === 'loading'" role="status" class="mt-4 text-ink-muted">Loading...</p>
  <Button
    v-if="status === 'ready' && nextAfter !== null"
    variant="secondary"
    size="sm"
    class="mt-4"
    @click="load(nextAfter)"
  >
    Show more
  </Button>
  <p class="mt-6 text-sm text-ink-muted">
    The admin role does not open this site. This site has its own username and password.
  </p>

  <Dialog :title="`Ban ${banning?.name}?`" :open="banning !== null" @close="banning = null">
    <p class="text-ink-muted">They are signed out at once and cannot sign in or send messages.</p>
    <div class="mt-6 flex justify-end gap-2">
      <Button variant="ghost" @click="banning = null">Cancel</Button>
      <Button @click="ban">Ban</Button>
    </div>
  </Dialog>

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
</template>
