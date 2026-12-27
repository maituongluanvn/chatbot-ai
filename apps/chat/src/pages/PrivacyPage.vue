<script setup lang="ts">
import OperatorNote from "../components/OperatorNote.vue";
import TextPage from "../components/TextPage.vue";
</script>

<template>
  <TextPage title="Privacy">
    <section>
      <h2 class="mb-2 font-semibold">What is stored</h2>
      <ul class="list-disc space-y-1 pl-6">
        <li>
          From Google or GitHub: your name, email address, picture address and account number there,
          with encrypted access tokens. Your password never reaches this site.
        </li>
        <li>Your chats, their titles and the files you attach.</li>
        <li>
          For each answer: the model, the time, the number of tokens and the cost. The row for a
          single answer is kept for 90 days, and daily sums stay longer.
        </li>
        <li>For each sign-in: the IP address and the browser, until a day after the session ends.</li>
      </ul>
    </section>
    <section>
      <h2 class="mb-2 font-semibold">Who receives it</h2>
      <p>
        Everything runs on Cloudflare. To answer you, your messages and files go to an AI model on
        Cloudflare Workers AI. The site tells Cloudflare's AI Gateway not to log them. Google or
        GitHub learn that you signed in here, and Cloudflare Turnstile checks on the sign-in page
        that you are not a robot.
      </p>
    </section>
    <section>
      <h2 class="mb-2 font-semibold">Who can read your chats</h2>
      <p>
        Other users cannot. The admin pages show your name, email address and usage, but not your
        chats. The operator has technical access to the storage. The logs hold no message text.
      </p>
    </section>
    <section>
      <h2 class="mb-2 font-semibold">Cookies</h2>
      <p>One cookie keeps you signed in. There are no cookies for ads or tracking.</p>
    </section>
    <section>
      <h2 class="mb-2 font-semibold">Your data</h2>
      <p>
        On your account page you can download everything, or delete your account. A deletion removes
        your account at once, and your chats and files shortly after. Cloudflare keeps backups for up to 30 days, and then they are gone too. Sums of usage stay without your name.
      </p>
    </section>
    <OperatorNote />
  </TextPage>
</template>
