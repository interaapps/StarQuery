<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { useMutationObserver } from '@vueuse/core'
import Chart from 'chart.js/auto'
import { circular, type Plot, type ChartSpec } from '../../../../types/chart.mts'
import { colorSets, formatter } from './chart-options'

const props = defineProps<{ spec: ChartSpec; plot: Plot; compact?: boolean }>()
const emit = defineEmits<{ inspect: [point: number, series: number] }>()
const canvas = ref<HTMLCanvasElement>()
let chart: Chart | undefined
function draw() {
  chart?.destroy()
  const el = canvas.value
  if (!el) return
  const { spec, plot, compact } = props
  const { points, labels } = plot
  const { kind, stacked = false } = spec
  const round = circular(kind),
    scatter = kind === 'scatter',
    horizontal = kind === 'horizontal',
    histogram = kind === 'histogram'
  const line = kind === 'line' || kind === 'area'
  const colors = colorSets[spec.palette ?? 'berry']
  const number = formatter(spec.format)
  const style = getComputedStyle(el)
  const text = style.color
  const grid = style.getPropertyValue('--app-border-color').trim()
  const ticks = { color: text, maxTicksLimit: compact ? 5 : 10, maxRotation: 0, font: { size: 11 } }
  const dimension = {
    stacked,
    grid: { display: false },
    ticks: {
      ...ticks,
      callback: (v: number | string) => {
        const label = points[Number(v)]?.label ?? ''
        const length = horizontal ? 24 : compact ? 11 : 18
        return label.length > length ? label.slice(0, length - 1) + '…' : label
      },
    },
  }
  const valueAxis = {
    stacked,
    beginAtZero: (!line && !scatter) || stacked,
    grid: { color: grid },
    border: { display: false },
    ticks: {
      ...ticks,
      precision:
        histogram || spec.aggregate === 'count' || spec.aggregate === 'distinct' ? 0 : undefined,
      callback: (v: number | string) => number.format(Number(v)),
    },
  }
  const total = round ? points.reduce((sum, p) => sum + (p.values[0] ?? 0), 0) : 0
  const palette = points.map((_, i) => colors[i % colors.length])
  chart = new Chart(el, {
    type: round
      ? kind === 'pie'
        ? 'pie'
        : 'doughnut'
      : scatter
        ? 'scatter'
        : line
          ? 'line'
          : 'bar',
    data: {
      labels: points.map((p) => p.label),
      datasets: labels.map((label, j) => {
        const color = colors[j % colors.length]
        return {
          label,
          data: scatter
            ? points.map((p) => ({ x: p.x!, y: p.values[j]! }))
            : points.map((p) => p.values[j]),
          borderColor: round ? style.getPropertyValue('--app-bg').trim() : color,
          backgroundColor: round ? palette : kind === 'area' ? color + '38' : color,
          pointBackgroundColor: color,
          borderWidth: line || round ? 2 : 0,
          borderRadius: histogram ? 1 : 4,
          maxBarThickness: histogram ? undefined : 60,
          categoryPercentage: histogram ? 1 : 0.8,
          barPercentage: histogram ? 0.98 : 0.88,
          pointRadius: scatter ? 4 : points.length > 60 ? 0 : 3,
          pointHitRadius: 8,
          pointHoverRadius: 5,
          fill: kind === 'area',
          tension: 0,
        }
      }),
    },
    options: {
      animation: false,
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: horizontal ? 'y' : 'x',
      interaction: {
        mode: round || scatter ? 'nearest' : 'index',
        intersect: round || scatter,
        axis: round || scatter ? 'xy' : horizontal ? 'y' : 'x',
      },
      onHover: (_, items) => {
        el.style.cursor = items.length ? 'pointer' : 'default'
      },
      onClick: (e, items, instance) => {
        if (!items.length) return
        const hit =
          e.native &&
          instance.getElementsAtEventForMode(e.native, 'nearest', { intersect: true }, false)[0]
        const target = hit || items[0]
        emit('inspect', target.index, target.datasetIndex)
      },
      plugins: {
        legend: {
          display: round ? points.length <= (compact ? 6 : 15) : labels.length > 1,
          position: 'bottom',
          labels: {
            color: text,
            usePointStyle: true,
            pointStyle: 'circle',
            boxWidth: 7,
            boxHeight: 7,
            font: { size: 11 },
            padding: 12,
          },
        },
        tooltip: {
          displayColors: labels.length > 1 || round,
          callbacks: {
            title: (items) => points[items[0]?.dataIndex]?.label ?? '',
            label: (ctx) => {
              const point = points[ctx.dataIndex]
              const n = point.values[ctx.datasetIndex]
              const value = n === null ? '—' : number.format(n)
              return (
                ctx.dataset.label +
                '  ' +
                value +
                (round && total ? '  ·  ' + (((n ?? 0) * 100) / total).toFixed(1) + '%' : '')
              )
            },
          },
        },
      },
      scales: round
        ? {}
        : horizontal
          ? { x: valueAxis, y: dimension }
          : { x: scatter ? { grid: { color: grid }, ticks } : dimension, y: valueAxis },
    },
  })
}
onMounted(draw)
watch(() => [props.plot, props.spec, props.compact], draw, { flush: 'post' })
useMutationObserver(document.documentElement, draw, {
  attributes: true,
  attributeFilter: ['class'],
})
onBeforeUnmount(() => chart?.destroy())

function download(name: string) {
  const el = canvas.value
  if (!el) return
  const output = document.createElement('canvas')
  const scale = el.width / Math.max(1, el.clientWidth)
  output.width = el.width + Math.ceil(40 * scale)
  output.height = el.height + Math.ceil(92 * scale)
  const ctx = output.getContext('2d')
  if (!ctx) return
  const style = getComputedStyle(el)
  ctx.fillStyle = style.getPropertyValue('--app-bg').trim() || '#fff'
  ctx.fillRect(0, 0, output.width, output.height)
  ctx.fillStyle = style.color
  ctx.scale(scale, scale)
  ctx.font = '600 17px system-ui'
  ctx.fillText(props.spec.title, 20, 30, el.clientWidth)
  ctx.font = '12px system-ui'
  ctx.fillText(name, 20, 51, el.clientWidth)
  ctx.drawImage(el, 20, 70, el.clientWidth, el.clientHeight)
  output.toBlob((blob) => {
    if (!blob) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = props.spec.title + '.png'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  })
}
defineExpose({ download })
</script>
<template>
  <div class="relative min-w-0 w-full">
    <canvas ref="canvas" class="opacity-95" role="img" :aria-label="spec.title" />
  </div>
</template>
