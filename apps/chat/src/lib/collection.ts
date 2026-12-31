import { computed, type Ref, ref } from "vue";

type Status = "idle" | "loading" | "ready" | "error";

/** What the app needs of an item in one of its own lists. */
interface Named {
  id: string;
  name: string;
  updatedAt: number;
}

/**
 * One list for the whole app, loaded once and shared by every page. Signing out reloads the
 * page, which clears it.
 */
export function createCollection<T extends Named>(fetchAll: () => Promise<T[]>) {
  const byId = ref(new Map<string, T>()) as Ref<Map<string, T>>;
  const status = ref<Status>("idle");

  async function load(): Promise<void> {
    if (status.value === "loading") return;
    status.value = "loading";
    try {
      byId.value = new Map((await fetchAll()).map((item) => [item.id, item]));
      status.value = "ready";
    } catch {
      status.value = "error";
    }
  }

  return {
    byId,
    status,
    /** Newest first, then by name. */
    sorted: computed(() =>
      [...byId.value.values()].sort(
        (a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name),
      ),
    ),
    find: (id: string | null) => (id ? byId.value.get(id) : undefined),
    /** Loads once, unless asked again. */
    ensure: () => (status.value === "idle" ? load() : Promise.resolve()),
    load,
  };
}
