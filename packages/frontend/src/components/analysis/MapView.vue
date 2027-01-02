<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch, shallowRef } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import Select from 'primevue/select'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { feature } from 'topojson-client'
import type { Topology } from 'topojson-specification'
import atlas from 'world-atlas/countries-110m.json'
import type { GeoJsonObject } from 'geojson'
import { coordinates } from './views'
import { type Row, type Snapshot } from './result-data'
import JsonTree from './JsonTree.vue'
const props = defineProps<{ data: Snapshot }>()
const pick = (pattern: RegExp) => props.data.columns.find((c) => pattern.test(c))
const label = ref(pick(/^(name|title|city|label|address)$/i))
const lat = ref(pick(/^(lat|latitude)$/i)),
  lon = ref(pick(/^(lon|lng|longitude)$/i))
const geo = ref(pick(/geo|location|point/i) ?? props.data.columns[0])
const mode = ref(lat.value && lon.value ? 'Coordinates' : 'GeoJSON')
const selected = shallowRef<Row>()
const plotted = ref(0)
const el = ref<HTMLElement>()
let map: L.Map | undefined
let group: L.FeatureGroup | undefined
useResizeObserver(el, () => map?.invalidateSize())
function draw() {
  if (!map) return
  group?.remove()
  group = L.featureGroup().addTo(map)
  selected.value = undefined
  plotted.value = 0
  for (const row of props.data.rows.slice(0, 5000)) {
    try {
      let layer: L.Layer
      if (mode.value === 'Coordinates') {
        if (!lat.value || !lon.value || lat.value === lon.value) continue
        const pair = coordinates(row[lat.value], row[lon.value])
        if (!pair) continue
        layer = L.circleMarker(pair, {
          radius: 6,
          color: '#fff',
          weight: 1,
          fillColor: '#db2777',
          fillOpacity: 0.9,
        })
      } else {
        const value = row[geo.value]
        const obj = typeof value === 'string' ? JSON.parse(value) : value
        if (!obj || typeof obj !== 'object') continue
        const geoLayer = L.geoJSON(obj as GeoJsonObject, {
          style: { color: '#db2777' },
          pointToLayer: (_, p) =>
            L.circleMarker(p, { radius: 6, fillOpacity: 0.85, color: '#db2777' }),
        })
        if (!geoLayer.getBounds().isValid()) continue
        layer = geoLayer
      }
      if (label.value && row[label.value] != null) {
        const text = document.createElement('span')
        text.textContent = String(row[label.value]).slice(0, 100)
        layer.bindTooltip(text, { permanent: props.data.rows.length <= 25, direction: 'top' })
      }
      layer.on('click', () => (selected.value = row))
      group.addLayer(layer)
      plotted.value++
    } catch {
      continue
    }
  }
  if (plotted.value) map.fitBounds(group.getBounds(), { padding: [24, 24], maxZoom: 12 })
  else map.setView([20, 0], 1)
}
watch([lat, lon, geo, mode, label], draw)
onMounted(() => {
  const world = atlas as unknown as Topology
  map = L.map(el.value!, { minZoom: 1, maxZoom: 18, preferCanvas: true }).setView([20, 0], 1)
  L.geoJSON(feature(world, world.objects.countries), {
    attribution: 'Natural Earth · world-atlas',
    style: { color: '#94a3b8', weight: 0.7, fillColor: '#edf2e8', fillOpacity: 1 },
    onEachFeature: (f, layer) => {
      const label = document.createElement('span')
      label.textContent = f.properties.name
      layer.bindTooltip(label)
    },
  }).addTo(map)
  draw()
})
onBeforeUnmount(() => map?.remove())
</script>
<template>
  <div class="flex items-center flex-wrap gap-2 text-xs mb-3">
    <Select
      size="small"
      v-model="mode"
      aria-label="Location format"
      :options="['Coordinates', 'GeoJSON']"
    />
    <template v-if="mode === 'Coordinates'">
      Latitude
      <Select size="small" v-model="lat" :options="data.columns" aria-label="Latitude" /> Longitude
      <Select size="small" v-model="lon" :options="data.columns" aria-label="Longitude" />
    </template>
    <Select v-else size="small" v-model="geo" :options="data.columns" aria-label="Geometry" />
    <Select
      size="small"
      v-model="label"
      placeholder="Label"
      aria-label="Map labels"
      :options="data.columns"
      show-clear
    />
    <button class="text-primary-500" @click="draw">Fit all</button>
    <span class="opacity-60"
      >{{ plotted }} / {{ data.rows.length }} rows · Offline map · First 5,000 rows</span
    >
  </div>
  <div class="grid md:grid-cols-[minmax(0,1fr)_16rem] gap-3 text-xs">
    <div ref="el" class="isolate rounded-lg h-[55vh] !bg-sky-100" />
    <div class="break-all max-h-[55vh] overflow-auto">
      <JsonTree v-if="selected" :value="selected" />
      <p v-else class="opacity-65">
        {{
          plotted
            ? 'Select a feature to inspect its row.'
            : 'No valid geometry. Check the selected columns.'
        }}
      </p>
    </div>
  </div>
</template>
