<script setup lang="ts">
import InstallNavButton from './InstallNavButton.vue'
import HomeScreenshotShowcase from './HomeScreenshotShowcase.vue'
import Landscape from './Landscape.vue'
import TourIcon from './TourIcon.vue'
import '../landing.css'

const sources = [
  ['postgresql', 'PostgreSQL'], ['mysql', 'MySQL'], ['sqlite', 'SQLite'],
  ['mongodb', 'MongoDB'], ['redis', 'Redis'], ['duckdb', 'DuckDB'],
]
</script>

<template>
  <div class="page-hero">
    <div class="intro">
      <h1>Your databases, <em>side by side.</em></h1>
      <p>Write SQL, browse documents and build live dashboards in one open-source workspace for desktop and web.</p>
      <div class="actions">
        <InstallNavButton large />
        <a href="/deploy/hosted"><TourIcon name="server" /> Self-host</a>
      </div>
    </div>
    <div class="horizon">
      <div class="scene"><Landscape /></div>
      <HomeScreenshotShowcase gallery="workspace" />
    </div>
  </div>

  <div class="below-fold">
    <div class="sources">
      <span v-for="[icon, name] in sources" :key="icon">
        <svg aria-hidden="true"><use :href="'/brands.svg#' + icon" /></svg>
        {{ name }}
      </span>
      <a href="/guide/datasources">All 16 datasources <TourIcon name="arrow" /></a>
    </div>
    <HomeScreenshotShowcase gallery="agent">
      <h2 id="desktop-agent">The desktop <em>AI agent.</em></h2>
      <p class="agent-intro">Ask about a query while you work. In Suggest mode, review SQL before it runs.</p>
    </HomeScreenshotShowcase>

    <section id="explore-starquery" class="paths">
      <div>
        <TourIcon name="laptop" />
        <h2>Start on your desktop.</h2>
        <p>Open a local SQLite or DuckDB file, or explore the sample store. Follow a customer to their orders and <a href="/guide/sql-editor">write your first query</a>.</p>
        <a href="/guide/getting-started">Get started <TourIcon name="arrow" /></a>
      </div>
      <div>
        <TourIcon name="server" />
        <h2>Bring your team.</h2>
        <p>Host StarQuery on your own server. Publish an <a href="/guide/interfaces">inventory dashboard</a> and choose who can trigger a stock check.</p>
        <a href="/deploy/hosted">Explore self-hosting <TourIcon name="arrow" /></a>
      </div>
    </section>
  </div>
</template>
