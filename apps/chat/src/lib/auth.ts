import type { Text } from "@chatbot-ai/i18n";
import { anonymousClient, usernameClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/vue";
import { ref } from "vue";

const client = createAuthClient({ plugins: [anonymousClient(), usernameClient()] });

export type Provider = "google" | "github";

export interface User {
  name: string;
  email: string;
  /** Chats without having signed in (#57). The address is a placeholder. */
  isAnonymous: boolean;
  /** Set for an account that an admin made (#85). Its address is made up and never shown. */
  username: string | null;
}

let current: User | null = null;

/** True when the server could not say who is signed in, so no page can work yet. */
export const isUnavailable = ref(false);

/** Known once the session is. Pages hide what a guest cannot use, and the server refuses it. */
export const isGuest = ref(false);

/**
 * Whether the app may link to the sign-in page (#61). The server decides, and main.ts asks it
 * before the first page. While false, visitors are guests and nothing offers to sign in.
 */
export const showsSignIn = ref(true);

const remember = (user: {
  name: string;
  email: string;
  isAnonymous?: boolean | null;
  username?: string | null;
}) => {
  current = {
    name: user.name,
    email: user.email,
    isAnonymous: user.isAnonymous === true,
    username: user.username ?? null,
  };
  isGuest.value = current.isAnonymous;
  return current;
};

/** Asks the server until someone is signed in. The server checks every request anyway. */
export async function getUser(): Promise<User | null> {
  if (!current) {
    const { data, error } = await client.getSession();
    isUnavailable.value = error !== null;
    if (error) throw new Error("Could not check who is signed in.");
    if (data?.user) remember(data.user);
  }
  return current;
}

/**
 * A session for someone who chose to chat without signing in. Resolves to null when it
 * started, else to why not: guests are off, or too many started from this address today.
 */
export async function startGuest(): Promise<Text | null> {
  const { data, error } = await client.signIn.anonymous();
  if (data?.user && !error) {
    remember(data.user);
    return null;
  }
  if (error?.status === 429) return { key: "signIn.guestTooMany" };
  if (error?.status === 404) return { key: "signIn.guestOff" };
  return { key: "signIn.notStarted" };
}

/** Leaves for the provider's page. Resolves only when that did not work. */
export async function signIn(
  provider: Provider,
  returnTo: string,
  /** From Turnstile, when the site uses it. */
  token: string | null,
): Promise<Text | null> {
  const { error } = await client.signIn.social(
    { provider, callbackURL: returnTo, errorCallbackURL: "/sign-in" },
    token ? { headers: { "x-captcha-response": token } } : undefined,
  );
  if (!error) return null;
  if (error.status === 404) return { key: "signIn.notSetUp" };
  if (error.status === 429) return { key: "signIn.tooMany" };
  if (error.status === 400 || error.status === 403) {
    return { key: "signIn.checkFailed" };
  }
  return { key: "signIn.notStarted" };
}

/** For an account that an admin made. Resolves to null when signed in, else to why not. */
export async function signInWithPassword(username: string, password: string): Promise<Text | null> {
  const { data, error } = await client.signIn.username({ username, password });
  if (data && !error) return null;
  // 422 is a name that no account can have.
  if (error?.status === 401 || error?.status === 422) return { key: "signIn.wrongPassword" };
  if (error?.status === 403) return { key: "signIn.suspended" };
  if (error?.status === 429) return { key: "signIn.tooMany" };
  return { key: "signIn.notStarted" };
}

/** A full page load, so nothing of this user stays in memory. Without sign-in, a new guest starts. */
export const goToSignIn = () => window.location.assign(showsSignIn.value ? "/sign-in" : "/");

export async function signOut(): Promise<void> {
  const { error } = await client.signOut();
  if (error) throw new Error("Could not sign out. Please try again.");
  goToSignIn();
}
