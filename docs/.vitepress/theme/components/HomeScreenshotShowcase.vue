<script setup lang="ts">
import { computed, ref } from 'vue'
import TourIcon from './TourIcon.vue'
import HostedWindowBar from './HostedWindowBar.vue'

const props = defineProps<{ gallery: 'workspace' | 'server' | 'agent' }>()

const workspace = [
  {
    label: 'Tables', icon: 'table', image: 'products',
    alt: 'StarQuery table browser with 18 products, their prices and stock levels',
    caption: 'Browse your product catalog, filter rows and edit cells directly in the table.',
    guide: '/guide/tables-and-results#browse-and-edit-rows',
  },
  {
    label: 'AI agent', icon: 'agent', image: 'agent-tab',
    alt: 'Full-width Agent tab in StarQuery Desktop with a question about 18 selected products',
    caption: 'Select rows and open the agent in a full tab to ask which products need restocking.',
    guide: '/guide/mcp#work-with-a-chat',
  },
  {
    label: 'Schema', icon: 'schema', image: 'schema',
    alt: 'PostgreSQL schema diagram linking customers, orders, order items and products',
    caption: 'Trace an order from the customer who placed it to the products they bought.',
    guide: '/guide/database-tools#schema-explorer',
  },
  {
    label: 'Charts', icon: 'chart', image: 'quick-chart',
    alt: 'Quick chart showing units in stock for four products, with chart and axis controls',
    caption: 'Chart the rows from a query and select a bar to see the records behind it.',
    guide: '/guide/tables-and-results#charts',
  },
  {
    label: 'Workflows', icon: 'flow', image: 'workflow',
    alt: 'Stock check workflow with a PostgreSQL lookup and a branch for stock below 25 units',
    caption: 'Pass a product code to a query and flag items with fewer than 25 units left.',
    guide: '/guide/workflows',
  },
] as const

const server = [
  {
    label: 'Dashboard', icon: 'panels', image: 'dashboard',
    alt: 'Published Inventory dashboard open as a viewer, with two charts and a searchable catalog',
    caption: 'A viewer can search the catalog and see stock by product and category.',
    guide: '/guide/interfaces#bind-data',
  },
  {
    label: 'Designer', icon: 'edit', image: 'designer',
    alt: 'Inventory interface editor with the component palette, draft layout and page settings',
    caption: 'Connect charts to a table and edit the draft while teammates use the published layout.',
    guide: '/guide/interfaces#build-a-customer-browser',
  },
  {
    label: 'Sharing', icon: 'users', image: 'sharing',
    alt: 'Publish interface dialog assigning Viewer, Editor and Operator roles to three members',
    caption: 'Choose who can view the dashboard, change its draft or run published actions.',
    guide: '/guide/interfaces#publish-and-share',
  },
  {
    label: 'Accounts', icon: 'server', image: 'users',
    alt: 'Administration page showing user accounts, roles, sign-in methods and account status',
    caption: 'Manage accounts and roles across the server. Use OpenID Connect for team sign-in.',
    guide: '/reference/permissions',
  },
  {
    label: 'AI agent', icon: 'agent', image: 'agent-workflow',
    alt: 'StarQuery Desktop with the shared Inventory dashboard and a draft mentioning the Stock check workflow',
    caption: 'Open your hosted project in StarQuery Desktop to use the agent with your account permissions.',
    guide: '/guide/mcp',
  },
] as const

const agent = [
  {
    label: 'Context', icon: 'mention', image: 'agent-mention',
    alt: 'Full-width Agent tab with a draft mentioning the products table in the Store datasource',
    caption: 'Type @ to reference a table, query result, interface or workflow in your prompt.',
    guide: '/guide/mcp#work-with-a-chat',
  },
  {
    label: 'Prompts', icon: 'terminal', image: 'agent-commands',
    alt: 'Agent command menu offering prompts for charts, SQL, schema explanations and more',
    caption: 'Start with /chart to visualize a result or /sql to draft a query. Edit the prompt before sending.',
    guide: '/guide/mcp#work-with-a-chat',
  },
  {
    label: 'Access', icon: 'lock', image: 'agent-access',
    alt: 'Workspace access settings for open editors, row samples, interface drafts and workflows',
    caption: 'Choose what the agent can inspect and limit how many rows it can share with your provider.',
    guide: '/guide/mcp#control-access',
  },
  {
    label: 'Providers', icon: 'plug', image: 'agent-providers',
    alt: 'Provider settings in StarQuery Desktop showing Codex, Claude Code, OpenCode and Antigravity',
    caption: 'Connect a local CLI to use chat. StarQuery starts with no provider selected.',
    guide: '/guide/electron#connect-the-desktop-agent',
  },
] as const

const shots = { workspace, server, agent }[props.gallery]
const active = ref(0)
const shot = computed(() => shots[active.value])
const lightbox = ref<HTMLDialogElement>()
const zoom = ref<HTMLDivElement>()
const desktopOnServer = computed(() => shot.value.image === 'agent-workflow')

// On narrow screens, start near the content instead of the workspace sidebar.
function positionScreenshot() {
  const panel = zoom.value
  if (!panel || !lightbox.value?.open) return
  const image = shot.value.image
  const width = panel.scrollWidth
  if (image === 'agent-tab' || image === 'agent-mention') {
    panel.scrollLeft = Math.min(width * 0.33, width * 0.61 - panel.clientWidth / 2)
  } else if (image === 'agent-workflow' || image === 'agent-commands') {
    panel.scrollLeft = width
  } else {
    panel.scrollLeft = image === 'products' ? width * 0.22 : 0
  }
}

function enlarge() {
  lightbox.value?.showModal()
  positionScreenshot()
}

function move(offset: number) {
  active.value = (active.value + offset + shots.length) % shots.length
}
</script>

<template>
  <figure class="tour" :class="{ 'agent-tour': gallery === 'agent', 'remote-desktop': desktopOnServer }"
    :aria-label="gallery === 'agent' ? 'Desktop agent screenshots' : 'StarQuery screenshots'">
    <button class="screenshot" :aria-label="'Enlarge screenshot of ' + shot.label" @click="enlarge">
      <HostedWindowBar v-if="gallery === 'server'" :desktop="desktopOnServer" :admin="shot.image === 'users'" />
      <img :src="'/screenshots/' + shot.image + '.png'" :alt="shot.alt" width="1360" height="748"
        :loading="gallery === 'agent' ? 'lazy' : 'eager'" :fetchpriority="gallery === 'agent' ? 'auto' : 'high'" />
    </button>
    <dialog ref="lightbox" aria-label="StarQuery screenshots" @click.self="lightbox?.close()"
      @keydown.left.prevent="move(-1)" @keydown.right.prevent="move(1)">
      <div class="viewer">
        <div class="viewer-bar">
          <button aria-label="Previous screenshot" @click="move(-1)"><TourIcon name="arrow" /></button>
          <span aria-live="polite">{{ active + 1 }} / {{ shots.length }} · {{ shot.label }}</span>
          <button aria-label="Next screenshot" @click="move(1)"><TourIcon name="arrow" /></button>
          <button aria-label="Close screenshots" @click="lightbox?.close()"><TourIcon name="close" /></button>
        </div>
        <div ref="zoom" class="zoom" tabindex="0">
          <img loading="lazy" :src="'/screenshots/' + shot.image + '.png'" :alt="shot.alt"
            width="1360" height="748" @load="positionScreenshot" />
        </div>
      </div>
    </dialog>
    <figcaption>
      <slot />
      <div class="picker" role="group" aria-label="Choose screenshot">
        <button v-for="(item, i) in shots" :key="item.image"
          :aria-pressed="active === i" @click="active = i">
          <TourIcon :name="item.icon" /> {{ item.label }}
        </button>
      </div>
      <p aria-live="polite">
        {{ shot.caption }}
        <a :href="shot.guide">Read the guide <TourIcon name="arrow" /></a>
      </p>
    </figcaption>
  </figure>
</template>

<style scoped>
.tour { position: relative; --toolbar-height: 42px; }
/* Keep the gallery controls still when switching from Chrome to the desktop window. */
.remote-desktop { padding-top: var(--toolbar-height); }
.screenshot {
  display: block;
  width: 100%;
  cursor: zoom-in;
  overflow: hidden;
  border-radius: 15px;
  box-shadow: 0 0 0 5px #ffffff38, 0 1px 5px #2c112523, 0 24px 60px -16px #2a0d2642;
}
.screenshot img { width: 100%; }
img { background: #17171a; }
img[src$="agent-workflow.png"] { background: white; }
.agent-tour {
  display: grid;
  width: 100%;
  grid-template-columns: 35% 60%;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid var(--rule);
  padding-block: 72px;
}
.agent-tour figcaption { grid-area: 1 / 1; text-align: left; }
.agent-tour .picker { margin: 22px 0 14px; justify-content: space-between; gap: 6px; }
.agent-tour .picker button { padding: 11px 0; gap: 4px; font-size: 13px; }
.agent-tour .picker svg { font-size: 15px; }
.agent-tour a { display: flex; margin: 12px 0 0; width: fit-content; }
.agent-tour p { text-wrap: pretty; }
.agent-tour .screenshot { box-shadow: 0 16px 42px -10px #29132538; }
figcaption { text-align: center; }
.picker {
  margin: 30px auto 16px;
  display: flex;
  justify-content: center;
  gap: 24px;
}
.picker button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 12px 6px;
  font-size: 15px;
  font-weight: 650;
  color: var(--muted);
  border-bottom: 2px solid transparent;
}
.picker svg, a svg { font-size: 18px; }
.picker button:is(:hover, [aria-pressed=true]) { color: var(--accent); }
.picker button[aria-pressed=true] { border-color: currentColor; }
figcaption p { font-size: 15px; line-height: 1.7; color: var(--muted); text-wrap: balance; }
a {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: 6px;
  white-space: nowrap;
  font-weight: 650;
  color: var(--accent);
}
a:hover { text-decoration: underline; text-underline-offset: 4px; }
dialog {
  margin: auto;
  width: min(96vw, 155vh);
  max-width: none;
  background: transparent;
  color: white;
  border: none;
}
dialog::backdrop { background: #100b13ed; }
.viewer-bar { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.viewer-bar button { padding: 12px; border-radius: 8px; font-size: 20px; }
.viewer-bar button:hover { background: #ffffff20; }
.viewer-bar button:first-child svg { transform: rotate(180deg); }
.viewer-bar button:last-child { margin-left: auto; }
.viewer-bar span { font-size: 14px; font-weight: 600; }
.zoom { overflow: auto; border-radius: 10px; overscroll-behavior: contain; }
.zoom img { width: 100%; min-width: min(1070px, 133svh); max-width: none; }
@media (max-width: 1120px) {
  .agent-tour { grid-template-columns: 40% 56%; }
  .agent-tour .picker button { flex-direction: column; flex: 1; }
}
@media (max-width: 960px) {
  .agent-tour { display: flex; flex-direction: column; padding: 36px 0; gap: 16px; }
  .agent-tour figcaption { display: contents; }
  .agent-tour .picker { margin: 0 auto; justify-content: center; gap: 24px; }
  .agent-tour .picker button { flex-direction: row; font-size: 15px; gap: 6px; }
  .agent-tour p { text-align: center; }
  .agent-tour a { margin: 6px auto 0; }
}
@media (max-width: 730px) {
  .tour { --toolbar-height: 34px; }
  .screenshot { border-radius: 8px; box-shadow: 0 0 0 3px #ffffff47, 0 14px 32px -10px #2a0d263b; }
  .picker, .agent-tour .picker { margin: 16px 0 12px; gap: 0; width: 100%; }
  .agent-tour { gap: 0; }
  .picker button, .agent-tour .picker button { flex: 1; flex-direction: column; font-size: clamp(11px, 3vw, 13px); padding: 8px 0; gap: 4px; }
  figcaption p { font-size: 14px; }
  a { margin: 6px auto 0; width: fit-content; display: flex; }
}
</style>
