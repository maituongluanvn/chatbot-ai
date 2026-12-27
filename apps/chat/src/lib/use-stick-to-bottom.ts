import { onScopeDispose, ref, type ShallowRef, watch } from "vue";

/** Follows new text while the user is at the bottom, and leaves the page alone otherwise. */
export function useStickToBottom(
  scroller: Readonly<ShallowRef<HTMLElement | null>>,
  content: Readonly<ShallowRef<HTMLElement | null>>,
) {
  const isAtBottom = ref(true);
  let lastTop = 0;

  const toBottom = () => {
    isAtBottom.value = true;
    const element = scroller.value;
    if (element) element.scrollTop = element.scrollHeight;
  };

  const onScroll = () => {
    const element = scroller.value;
    if (!element) return;
    const { scrollTop, scrollHeight, clientHeight } = element;
    if (scrollHeight - scrollTop - clientHeight < 8) isAtBottom.value = true;
    // Only moving up means the user left. New text also puts the bottom further away.
    else if (scrollTop < lastTop) isAtBottom.value = false;
    lastTop = scrollTop;
  };

  const observer = new ResizeObserver(() => {
    if (isAtBottom.value) toBottom();
  });
  watch([scroller, content], ([element, inner], _old, onCleanup) => {
    if (!element || !inner) return;
    element.addEventListener("scroll", onScroll, { passive: true });
    // The scroller changes size when the composer grows or a phone shows its keyboard.
    observer.observe(element);
    observer.observe(inner);
    onCleanup(() => {
      element.removeEventListener("scroll", onScroll);
      observer.disconnect();
    });
  });
  onScopeDispose(() => observer.disconnect());

  return { isAtBottom, toBottom };
}
