<script setup lang="ts">
import {
  type AdminConnection,
  type AdminModel,
  MOCK_ACCOUNT_ID,
  SaveConnectionSchema,
  type SavedConnection,
} from "@chatbot-ai/shared/admin";
import {
  Button,
  Card,
  ConfirmDialog,
  ErrorNotice,
  Field,
  Input,
  LoadState,
  PageHeader,
} from "@chatbot-ai/ui/components";
import { computed, onMounted, reactive, ref } from "vue";
import {
  fetchConnection,
  fetchModels,
  messageOf,
  removeConnection,
  saveConnection,
} from "../lib/api";
import { useLoad } from "../lib/load";
import { say } from "../lib/toast";

const connection = ref<AdminConnection | null>(null);
const models = ref<AdminModel[]>([]);
const defaultModel = computed(() => models.value.find(({ isDefault }) => isDefault));
const form = reactive({
  mode: "token" as "binding" | "token",
  accountId: "",
  gatewayId: "",
  token: "",
  providerModelId: "",
  password: "",
});

function show(next: AdminConnection) {
  connection.value = next;
  const saved = next.source === "saved" ? next : null;
  Object.assign(form, {
    // Shows every field at first. The other choice hides the account ID and the token.
    mode: saved?.mode ?? "token",
    accountId: saved?.accountId ?? "",
    gatewayId: saved?.gatewayId ?? "",
    token: "",
    password: "",
  });
}

const {
  status,
  error: loadError,
  load,
} = useLoad(async () => {
  const [current, list] = await Promise.all([fetchConnection(), fetchModels()]);
  models.value = list;
  form.providerModelId = defaultModel.value?.providerModelId ?? "";
  show(current);
});
onMounted(load);

const SOURCES = {
  saved: "Saved on this site",
  environment: "From the values of the deployment",
  mock: "Not connected. A mock model answers on this computer.",
};
const accountId = computed(() => form.accountId.trim().toLowerCase());
const keepsToken = computed(
  () =>
    connection.value?.tokenLast4 != null &&
    !connection.value.problem &&
    connection.value.accountId === accountId.value,
);
const tokenHint = computed(() =>
  keepsToken.value
    ? `Leave it empty to keep the saved token, which ends in ${connection.value?.tokenLast4}.`
    : "It is stored encrypted and never shown again.",
);
// Built out of the deployed app, which would ask Cloudflare for this account.
const localHint = import.meta.env.DEV
  ? `On this computer, the account ID ${MOCK_ACCOUNT_ID} with any token reaches the mock model.`
  : "";
const accountHint = `32 letters and digits. ${localHint}`;

const FIELD_NAMES: Record<string, string> = {
  accountId: "Account ID (32 characters, digits and the letters a to f)",
  gatewayId: "Gateway ID (letters, digits, - and _, 64 at most)",
  token: "API token",
  providerModelId: "Model ID (it must look like openai/gpt-6.2-sol or @cf/author/name)",
  password: "Admin password",
};

const error = ref<string | null>(null);
const isSaving = ref(false);
const tests = ref<SavedConnection["tests"]>([]);

async function submit() {
  error.value = null;
  tests.value = [];
  const token = form.token.trim();
  const { mode, password } = form;
  const shared = {
    mode,
    gatewayId: form.gatewayId.trim(),
    providerModelId: form.providerModelId.trim(),
    password,
  };
  const parsed = SaveConnectionSchema.safeParse(
    mode === "token"
      ? { ...shared, accountId: accountId.value, ...((token || !keepsToken.value) && { token }) }
      : shared,
  );
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0]);
    error.value = `Check this field: ${FIELD_NAMES[field] ?? field}.`;
    return;
  }
  isSaving.value = true;
  try {
    const saved = await saveConnection(parsed.data);
    show(saved.connection);
    tests.value = saved.tests;
    say(`Saved. ${saved.tests[0]?.label} is the default now and answers the next message.`);
    // Only for the names on this page, so a failure here must not look like a failed save.
    models.value = await fetchModels().catch(() => models.value);
  } catch (cause) {
    error.value = messageOf(cause);
    form.password = "";
  } finally {
    isSaving.value = false;
  }
}

const isRemoving = ref(false);
const removePassword = ref("");
const removeError = ref<string | null>(null);
const askRemove = () => {
  isRemoving.value = true;
  removePassword.value = "";
  removeError.value = null;
};
async function remove() {
  isSaving.value = true;
  removeError.value = null;
  try {
    show(await removeConnection(removePassword.value));
    tests.value = [];
    isRemoving.value = false;
    say("Removed.");
  } catch (cause) {
    removeError.value = messageOf(cause);
  } finally {
    isSaving.value = false;
  }
}

const LINK =
  "text-primary-700 underline hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:text-primary-400 dark:focus-visible:outline-primary-400";
const SUMMARY =
  "w-fit cursor-pointer rounded-sm text-sm font-medium text-primary-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:text-primary-400 dark:focus-visible:outline-primary-400";
const RADIO = "mt-1 size-4 accent-primary-600 dark:accent-primary-400";
</script>

<template>
  <PageHeader
    title="Connection"
    description="The Cloudflare AI Gateway that every model call goes through, and the model that answers."
  />
  <LoadState :status="status" :error="loadError" @retry="load">
    <div v-if="connection" class="max-w-2xl space-y-6">
      <Card>
        <h2 class="font-semibold text-highlighted">In use now</h2>
        <p class="mt-1 text-sm text-default wrap-anywhere">{{ SOURCES[connection.source] }}</p>
        <ErrorNotice v-if="connection.problem" :message="connection.problem" class="mt-3" />
        <dl v-if="connection.gatewayId" class="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div>
            <dt class="text-toned">Gateway</dt>
            <dd class="text-default wrap-anywhere">{{ connection.gatewayId }}</dd>
          </div>
          <div>
            <dt class="text-toned">Account</dt>
            <dd class="text-default wrap-anywhere">
              {{ connection.accountId ?? "The account of this server" }}
            </dd>
          </div>
          <div v-if="connection.tokenLast4">
            <dt class="text-toned">Token</dt>
            <dd class="text-default">Ends in {{ connection.tokenLast4 }}</dd>
          </div>
          <div v-if="defaultModel">
            <dt class="text-toned">Default model</dt>
            <dd class="text-default wrap-anywhere">{{ defaultModel.label }}</dd>
          </div>
          <div v-if="connection.updatedAt">
            <dt class="text-toned">Changed</dt>
            <dd class="text-default">{{ new Date(connection.updatedAt).toLocaleString() }}</dd>
          </div>
        </dl>
        <Button
          v-if="connection.source === 'saved'"
          variant="secondary"
          size="sm"
          class="mt-4"
          :disabled="isSaving"
          @click="askRemove"
        >
          Remove
        </Button>
      </Card>

      <form class="space-y-4" novalidate @submit.prevent="submit">
        <fieldset class="space-y-2" :disabled="isSaving">
          <legend class="mb-2 font-semibold text-highlighted">Change the connection</legend>
          <label class="flex items-start gap-3 text-default">
            <input v-model="form.mode" type="radio" value="token" :class="RADIO" />
            <span>
              API token
              <span class="block text-sm text-toned">For a gateway in any Cloudflare account.</span>
            </span>
          </label>
          <label class="flex items-start gap-3 text-default">
            <input
              v-model="form.mode"
              type="radio"
              value="binding"
              :class="RADIO"
              :disabled="!connection.hasBinding"
            />
            <span>
              This Cloudflare account
              <span class="block text-sm text-toned">
                {{
                  connection.hasBinding
                    ? "A gateway ID and a model ID. No token is needed."
                    : "Not available: a server on your computer has no account of its own."
                }}
              </span>
            </span>
          </label>
        </fieldset>

        <details class="text-sm text-default">
          <summary :class="SUMMARY">How to get these values</summary>
          <ol class="mt-2 list-decimal space-y-1 pl-5">
            <li>
              Open
              <a
                href="https://dash.cloudflare.com/?to=/:account/ai/ai-gateway"
                target="_blank"
                rel="noreferrer"
                :class="LINK"
                >AI Gateway in Cloudflare</a
              >
              and create a gateway.
              Its name is the gateway ID.
              <template v-if="form.mode === 'token'">
                The account ID is in the address of that page, right after dash.cloudflare.com/.
              </template>
            </li>
            <template v-if="form.mode === 'token'">
              <li>
                Create a token on
                <a
                  href="https://dash.cloudflare.com/profile/api-tokens"
                  target="_blank"
                  rel="noreferrer"
                  :class="LINK"
                  >the page for API tokens</a
                >
                with one permission, Workers AI Read, for this account only.
              </li>
            </template>
            <li>
              Copy a model ID from
              <a
                href="https://developers.cloudflare.com/ai/models/"
                target="_blank"
                rel="noreferrer"
                :class="LINK"
                >the model list of Cloudflare</a
              >. Models that start with @cf/ run on Cloudflare. For others, such as
              openai/gpt-6.2-sol, load AI Gateway credits first, or store your key of that company under
              Provider Keys of the gateway.
            </li>
            <li>In the settings of the gateway, turn off logs. They would hold every prompt.</li>
          </ol>
        </details>

        <template v-if="form.mode === 'token'">
          <p v-if="!connection.canSaveToken" class="text-sm text-error-700 dark:text-error-400">
            The server cannot keep a token: BETTER_AUTH_SECRET is missing.
          </p>
          <Field label="Account ID" :hint="accountHint">
            <Input
              v-model="form.accountId"
              autocomplete="off"
              spellcheck="false"
              :disabled="isSaving"
            />
          </Field>
        </template>
        <Field label="Gateway ID">
          <Input
            v-model="form.gatewayId"
            autocomplete="off"
            spellcheck="false"
            :disabled="isSaving"
          />
        </Field>
        <Field v-if="form.mode === 'token'" label="API token" :hint="tokenHint">
          <Input v-model="form.token" type="password" autocomplete="off" :disabled="isSaving" />
        </Field>
        <Field
          label="Model ID"
          hint="Such as openai/gpt-6.2-sol or @cf/openai/gpt-oss-120b. It is tested first, then becomes the default."
        >
          <Input
            v-model="form.providerModelId"
            placeholder="openai/gpt-6.2-sol"
            list="known-models"
            autocomplete="off"
            spellcheck="false"
            :disabled="isSaving"
          />
        </Field>
        <datalist id="known-models">
          <option v-for="model in models" :key="model.id" :value="model.providerModelId">
            {{ model.label }}
          </option>
        </datalist>
        <Field
          label="Admin password"
          hint="Asked again, because the gateway receives every message of every user."
        >
          <Input
            v-model="form.password"
            type="password"
            autocomplete="current-password"
            :disabled="isSaving"
          />
        </Field>
        <ErrorNotice v-if="error" :message="error" />
        <div v-if="tests.length > 0" class="space-y-1 text-sm">
          <p
            v-for="{ label, failure } in tests"
            :key="label"
            class="wrap-anywhere"
            :class="failure ? 'text-error-700 dark:text-error-400' : 'text-default'"
          >
            {{ label }}: {{ failure ?? "answered" }}
          </p>
        </div>
        <Button type="submit" :disabled="isSaving">
          {{ isSaving ? "Testing..." : "Test and save" }}
        </Button>
      </form>
    </div>
  </LoadState>

  <ConfirmDialog
    title="Remove the connection?"
    :open="isRemoving"
    confirm-label="Remove"
    :busy="isSaving || !removePassword"
    @close="isRemoving = false"
    @confirm="remove"
  >
    <p>The saved token is deleted. Chats go back to the values of the deployment.</p>
    <Field label="Admin password">
      <Input v-model="removePassword" type="password" autocomplete="current-password" />
    </Field>
    <ErrorNotice v-if="removeError" :message="removeError" />
  </ConfirmDialog>
</template>
