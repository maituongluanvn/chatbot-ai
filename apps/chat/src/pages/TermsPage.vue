<script setup lang="ts">
import OperatorNote from "../components/OperatorNote.vue";
import TextPage from "../components/TextPage.vue";
</script>

<template>
  <TextPage title="Terms">
    <section>
      <h2 class="mb-2 font-semibold">The service</h2>
      <p>
        This site lets you chat with AI models. It can change, be slow or stop, and there is a daily
        limit for each account. It comes without a guarantee.
      </p>
    </section>
    <section>
      <h2 class="mb-2 font-semibold">Answers can be wrong</h2>
      <p>
        AI models make mistakes and can sound sure when they are wrong. Check an answer before you
        rely on it, above all for health, law, money or safety.
      </p>
    </section>
    <section>
      <h2 class="mb-2 font-semibold">What you may not do</h2>
      <ul class="list-disc space-y-1 pl-6">
        <li>Break the law, or help others to break it.</li>
        <li>Harass, threaten or deceive people.</li>
        <li>Create sexual content about minors.</li>
        <li>Attack or overload the service, or get around its limits.</li>
        <li>Upload files that you have no right to use.</li>
      </ul>
      <p class="mt-2">An account that breaks these rules can be suspended.</p>
    </section>
    <section>
      <h2 class="mb-2 font-semibold">Your content</h2>
      <p>
        Your messages and files stay yours. The service uses them only to answer you, as the
        <RouterLink to="/privacy" class="text-link underline">privacy page</RouterLink> describes.
      </p>
    </section>
    <section>
      <h2 class="mb-2 font-semibold">Leaving</h2>
      <p>You can delete your account at any time on your account page.</p>
    </section>
    <OperatorNote />
  </TextPage>
</template>
