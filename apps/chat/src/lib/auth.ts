import { createAuthClient } from "better-auth/vue";
import { ref } from "vue";

const client = createAuthClient();

export type Provider = "google" | "github";

export interface User {
  name: string;
  email: string;
}

let current: User | null = null;

/** True when the server could not say who is signed in, so no page can work yet. */
export const isUnavailable = ref(false);

/** Asks the server until someone is signed in. The server checks every request anyway. */
export async function getUser(): Promise<User | null> {
  if (!current) {
    const { data, error } = await client.getSession();
    isUnavailable.value = error !== null;
    if (error) throw new Error("Could not check who is signed in.");
    current = data?.user ?? null;
  }
  return current;
}

/** Leaves for the provider's page. Resolves only when that did not work. */
export async function signIn(
  provider: Provider,
  returnTo: string,
  /** From Turnstile, when the site uses it. */
  token: string | null,
): Promise<string | null> {
  const { error } = await client.signIn.social(
    { provider, callbackURL: returnTo, errorCallbackURL: "/sign-in" },
    token ? { headers: { "x-captcha-response": token } } : undefined,
  );
  if (!error) return null;
  if (error.status === 404) return "This sign-in option is not set up here.";
  if (error.status === 429) return "Too many attempts. Wait a minute, then try again.";
  if (error.status === 400 || error.status === 403) {
    return "The security check did not pass. Please try again.";
  }
  return "Sign-in did not start. Please try again.";
}

/** A full page load, so nothing of this user stays in memory. */
export const goToSignIn = () => window.location.assign("/sign-in");

export async function signOut(): Promise<void> {
  const { error } = await client.signOut();
  if (error) throw new Error("Could not sign out. Please try again.");
  goToSignIn();
}
