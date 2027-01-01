<script setup lang="ts">
import TourIcon from './TourIcon.vue'

defineProps<{ desktop: boolean; admin: boolean }>()
</script>

<template>
  <span class="window-bar" :class="{ desktop }" aria-hidden="true">
    <span class="tabs">
      <span class="lights"><i /><i /><i /></span>
      <span v-if="desktop" class="window-title">StarQuery Desktop</span>
      <template v-else>
        <span class="tab">StarQuery <TourIcon name="close" /></span>
        <TourIcon name="plus" />
      </template>
    </span>
    <span v-if="!desktop" class="toolbar">
      <TourIcon class="back" name="arrow" />
      <TourIcon class="forward" name="arrow" />
      <TourIcon name="reload" />
      <span class="address">
        <TourIcon name="site" />
        <span>starquery.example.com<span v-if="admin" class="path">/admin/users</span></span>
        <TourIcon class="bookmark" name="star" />
      </span>
      <svg width="4" height="16" viewBox="0 0 4 16" fill="currentColor">
        <circle v-for="y in [3, 8, 13]" :key="y" cx="2" :cy="y" r="1.45" />
      </svg>
    </span>
  </span>
</template>

<style scoped>
.window-bar {
  display: block;
  background: #e4e6ec;
  color: #424651;
  border-bottom: 1px solid #dfe0e5;
  font: 13px/1.2 system-ui, sans-serif;
  letter-spacing: 0;
  user-select: none;
}
.tabs, .tab, .lights, .toolbar, .address { display: flex; align-items: center; }
.tabs { height: 36px; gap: 16px; padding: 0 16px; font-size: 16px; }
.lights { gap: 7px; }
.lights i { width: 11px; height: 11px; border-radius: 50%; background: #ff6159; }
.lights i:nth-child(2) { background: #ffbd44; }
.lights i:last-child { background: #28c840; }
.tab {
  align-self: flex-end;
  gap: 8px;
  padding: 0 12px;
  height: 30px;
  width: 192px;
  border-radius: 10px 10px 0 0;
  background: #fff;
  font-size: 12px;
}
.tab::before { content: ''; width: 17px; height: 17px; background: url('/logo.svg') center / contain no-repeat; }
.tab svg { margin-left: auto; font-size: 13px; }
.toolbar { padding: 0 17px; height: var(--toolbar-height); gap: 16px; background: #fff; font-size: 16px; }
.back { transform: rotate(180deg); }
.forward { color: #a7abb5; }
.address {
  flex: 1;
  gap: 8px;
  border-radius: 18px;
  height: 29px;
  padding: 0 12px;
  background: #f0f2f6;
  color: #262930;
  font-size: 13px;
}
.address svg { font-size: 15px; }
.bookmark { margin-left: auto; }
.path { color: #656975; }
.desktop .tabs { position: relative; justify-content: center; }
.desktop .lights { position: absolute; left: 16px; }
.window-title { font-size: 13px; font-weight: 600; }
@media (max-width: 730px) {
  .tabs { height: 28px; gap: 12px; padding: 0 10px; font-size: 13px; }
  .lights { gap: 4px; }
  .lights i { width: 8px; height: 8px; }
  .tab { height: 24px; width: 130px; font-size: 10px; padding: 0 8px; gap: 5px; }
  .tab::before { width: 14px; height: 14px; }
  .toolbar { gap: 9px; font-size: 13px; padding: 0 10px; }
  .address { font-size: 11px; height: 23px; padding: 0 8px; gap: 4px; }
  .address svg { font-size: 12px; }
  .forward, .bookmark { display: none; }
}
@media (max-width: 390px) {
  .path { display: none; }
}
</style>
