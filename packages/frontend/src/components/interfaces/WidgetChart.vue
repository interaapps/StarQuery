<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Chart from 'chart.js/auto'
import { format, type Widget } from './model'
import { numeric, type Row } from '../analysis/result-data'
const props = defineProps<{ item: Widget; rows: Row[]; category: string }>()
const canvas = ref<HTMLCanvasElement>()
let chart: Chart | undefined
function draw() {
  chart?.destroy()
  if (!canvas.value) return
  const { item, rows, category } = props
  const type = ['line', 'pie', 'doughnut'].includes(item.display)
    ? (item.display as 'line' | 'pie' | 'doughnut')
    : 'bar'
  const round = type === 'pie' || type === 'doughnut'
  const counts = new Map<string, number>()
  rows.forEach((r) => {
    const label = format(r[category])
    counts.set(label, (counts.get(label) || 0) + (item.field ? (numeric(r[item.field]) ?? 0) : 1))
  })
  const color = getComputedStyle(canvas.value).color
  chart = new Chart(canvas.value, {
    type,
    data: {
      labels: [...counts.keys()],
      datasets: [
        {
          label: item.field || 'Rows',
          data: [...counts.values()],
          borderWidth: type === 'line' ? 2 : 0,
          backgroundColor: round
            ? ['#db437c', '#7485e9', '#3db6a0', '#ecaa51', '#ab85df', '#70badd']
            : '#d9467d',
          borderColor: '#d9467d',
          borderRadius: 4,
          pointRadius: counts.size > 60 ? 0 : 3,
          tension: 0.25,
        },
      ],
    },
    options: {
      animation: false,
      maintainAspectRatio: false,
      plugins: { legend: { display: round && counts.size < 13, labels: { color } } },
      scales: round
        ? {}
        : {
            x: { ticks: { color, maxTicksLimit: 10 }, grid: { display: false } },
            y: { ticks: { color }, beginAtZero: true },
          },
    },
  })
}
onMounted(draw)
watch(() => [props.rows, props.category, props.item.field, props.item.display], draw, {
  flush: 'post',
})
onBeforeUnmount(() => chart?.destroy())
</script>
<template>
  <div class="relative flex-1 min-h-0">
    <canvas ref="canvas" role="img" :aria-label="item.title" />
  </div>
</template>
