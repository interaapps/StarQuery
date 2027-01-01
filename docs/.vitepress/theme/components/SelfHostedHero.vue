<script setup lang="ts">
import Landscape from './Landscape.vue'
import HomeScreenshotShowcase from './HomeScreenshotShowcase.vue'
import TourIcon from './TourIcon.vue'
import DeployButton from './DeployButton.vue'
import '../landing.css'
</script>

<template>
  <div class="page-hero hosted">
    <div class="intro">
      <h1>Your team, <em>your server.</em></h1>
      <p>Host StarQuery on your own infrastructure. Share live dashboards and let teammates run approved actions from their browser.</p>
      <div class="actions">
        <DeployButton />
        <a href="/deploy/initial-config">Config generator <TourIcon name="arrow" /></a>
      </div>
    </div>
    <div class="horizon">
      <div class="scene"><Landscape night /></div>
      <HomeScreenshotShowcase gallery="server" />
    </div>
  </div>
</template>
