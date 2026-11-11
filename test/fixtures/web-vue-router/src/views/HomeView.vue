<script setup lang="ts">
import { useRouter } from 'vue-router';
const router = useRouter();
function open(id: string) { router.push({ name: 'recipe', params: { id } }); }
</script>

<template>
  <main>
    <h1>Recipes</h1>
    <RouterLink to="/favorites">Favorites</RouterLink>
    <button @click="open('1')">Pancakes</button>
  </main>
</template>
