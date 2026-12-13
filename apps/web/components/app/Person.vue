<script setup lang="ts">
/** One person in discovery, daily picks or received likes. Actions go in the default slot. */
defineProps<{ person: any; badge?: string }>();
const { locale, tr } = useSakan();
const country = (c: string) => countryNames[c]?.[locale.value === 'ar' ? 0 : 1] || c;
</script>
<template>
  <article class="card person">
    <header>
      <span class="avatar" aria-hidden="true">{{ Array.from(String(person.display_name || '?'))[0] }}</span>
      <div class="grow">
        <h3>{{ person.display_name }}<span v-if="person.age">، {{ person.age }}</span></h3>
        <p class="muted">{{ person.city }} · {{ country(person.country) }}</p>
      </div>
      <span v-if="Number(person.verified)" class="tag">✓ {{ tr('موثق', 'Verified') }}</span>
      <span v-if="badge" class="tag gold">★ {{ badge }}</span>
    </header>
    <p v-if="person.note" class="note">“{{ person.note }}”</p>
    <p v-if="person.bio">{{ person.bio }}</p>
    <p v-if="person.goals" class="muted">{{ tr('الهدف: ', 'Goal: ') }}{{ person.goals }}</p>
    <ul v-if="person.interests?.length" class="chips"><li v-for="i in person.interests" :key="i" class="tag">{{ i }}</li></ul>
    <div class="actions"><slot /></div>
  </article>
</template>
