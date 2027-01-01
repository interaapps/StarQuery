<script setup lang="ts">
const paths = {
  table: 'M3 4h18v16H3zM3 9h18M3 14.5h18M9 9v11',
  plus: 'M5 12h14M12 5v14',
  reload: 'M20 5v6h-6m6-1a8 8 0 1 0-.8 6',
  site: 'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0m7 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
  star: 'm12 2 3 6.5 7 1-5 5 1.1 7-6.1-3.4-6.1 3.4 1.1-7-5-5 7-1z',
  agent: 'M10 5Q11 13 19 14Q11 15 10 23Q9 15 1 14Q9 13 10 5ZM19 2v6m-3-3h6',
  mention: 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0v1a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-5 8M16 8v4',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  plug: 'M7 3v6m10-6v6M5 9h14v2a7 7 0 0 1-14 0zM12 18v4',
  close: 'M6 6l12 12M6 18 18 6',
  schema: 'M8 3h8v6H8zM2 15h7v6H2zM15 15h7v6h-7zM12 9v3m-7 3v-3h14v3',
  edit: 'M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4',
  server: 'M3 3h18v7H3zM3 14h18v7H3zM7 6.5h.2M7 17.5h.2',
  terminal: 'M4 5l7 7-7 7m9 0h7',
  panels: 'M3 3h8v10H3zM15 3h6v5h-6zM3 17h8v4H3zM15 12h6v9h-6z',
  flow: 'M3 3h7v7H3zM14 14h7v7h-7zM6.5 10v5a2.5 2.5 0 0 0 2.5 2.5h5M14 6h6m-3-3v6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  chart: 'M3 3v18h18M7 15l4-5 4 2 6-7',
  users: 'M3 21v-2a6 6 0 0 1 12 0v2M9 3a4 4 0 1 1 0 8 4 4 0 1 1 0-8m8 1a4 4 0 0 1 0 7m1 3q4 2 3 7',
  laptop: 'M4 16V4h16v12M2 17h20l-1 3H3z',
}
defineProps<{ name: keyof typeof paths }>()
</script>

<template>
  <svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="paths[name]" />
  </svg>
</template>
