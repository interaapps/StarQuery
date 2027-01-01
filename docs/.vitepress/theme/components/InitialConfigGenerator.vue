<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import {
  connection,
  drivers,
  generate,
  slug,
  starter,
  type Project,
  type Source,
} from '../../../../packages/types/initial-config.mts'

const setup = reactive(starter())
let nextId = 4
let nextSource = 1
const sections = ['Workspaces', 'Roles', 'Users'] as const
const section = ref<(typeof sections)[number]>('Workspaces')
const files = { json: 'bootstrap.json', env: 'bootstrap.env' }
const selected = ref<keyof typeof files>('json')
const inlineSecrets = ref(false)
const reveal = ref(false)
const output = computed(() => generate(setup, { inlineSecrets: inlineSecrets.value }))
const content = computed(() => output.value[selected.value])
const sensitive = computed(
  () => output.value.hasSecrets && selected.value === (inlineSecrets.value ? 'json' : 'env'),
)
const preview = computed(() =>
  sensitive.value && !reveal.value
    ? generate(setup, { inlineSecrets: inlineSecrets.value, maskSecrets: true })[selected.value]
    : content.value,
)
const feedback = ref('')
watch([output, selected, section], () => {
  if (!output.value.env) selected.value = 'json'
  reveal.value = false
  feedback.value = ''
})
function download() {
  const link = document.createElement('a')
  const type = selected.value === 'json' ? 'application/json' : 'text/plain'
  link.href = URL.createObjectURL(new Blob([content.value], { type }))
  link.download = files[selected.value]
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

async function copy() {
  try {
    await navigator.clipboard.writeText(content.value)
    feedback.value = 'Copied'
  } catch {
    feedback.value = 'Clipboard unavailable. Download the file instead.'
  }
}

function removeRole(id: number) {
  setup.roles = setup.roles.filter((r) => r.id !== id)
  for (const user of setup.users) user.roles = user.roles.filter((role) => role !== id)
}
function removeProject(id: number) {
  setup.projects = setup.projects.filter((p) => p.id !== id)
  for (const role of setup.roles) role.grants = role.grants.filter((g) => g.project !== id)
}
function removeSource(projectId: number, sourceId: number) {
  const project = setup.projects.find((p) => p.id === projectId)!
  project.sources = project.sources.filter((s) => s.id !== sourceId)
  for (const role of setup.roles) role.grants = role.grants.filter((g) => g.source !== sourceId)
}
function addSource(project: Project) {
  const id = nextId++
  const index = nextSource++
  project.sources.push({
    id,
    name: 'Database ' + index,
    type: 'postgres',
    prefix: 'DB_' + index,
    values: {},
    tls: '',
  })
}

function changeDriver(project: Project, index: number, type: Source['type']) {
  const { id, name, prefix } = project.sources[index]!
  // Don't carry old credentials or a port override over to a different service.
  project.sources[index] = {
    id,
    name,
    prefix,
    type,
    values: {},
    tls: '',
    mongoHost: true,
    elasticAuth: 'apiKey',
    pathStyle: type === 'minio',
  }
}

function addUser() {
  const id = nextId++
  setup.users.push({
    id,
    name: '',
    email: '',
    roles: [],
    passwordEnv: 'USER_' + id + '_PASSWORD',
    keyEnv: '',
  })
}
</script>

<template>
  <div class="generator">
    <div class="switches" aria-label="Configuration sections">
      <button
        v-for="(label, i) in sections"
        :key="label"
        :aria-pressed="section === label"
        @click="section = label"
      >
        {{ label }} <span>{{ [setup.projects, setup.roles, setup.users][i].length }}</span>
      </button>
    </div>
    <div v-if="section === 'Workspaces'" class="fields">
      <div v-for="p in setup.projects" :key="p.id" class="block-fields">
        <div class="row">
          <label>Workspace name<input v-model="p.name" maxlength="255" /></label>
          <button class="remove" @click="removeProject(p.id)">Remove</button>
        </div>
        <small>Slug · {{ slug(p.name) || 'Missing' }}</small>
        <div v-for="(s, index) in p.sources" :key="s.id" class="nested">
          <div class="row">
            <label>Datasource name<input v-model="s.name" maxlength="255" /></label>
            <label
              >Driver<select v-model="s.type" @change="changeDriver(p, index, s.type)">
                <option v-for="(driver, key) in drivers" :key="key" :value="key">
                  {{ driver.label }}
                </option>
              </select></label
            >
          </div>
          <div v-if="s.values" class="connections">
            <label v-if="s.type === 'mongodb'"
              >Connection
              <select v-model="s.mongoHost">
                <option :value="true">Host and port</option>
                <option :value="false">Connection URI</option>
              </select>
            </label>
            <label v-if="s.type === 'elasticsearch'"
              >Authentication
              <select v-model="s.elasticAuth">
                <option value="apiKey">API key</option>
                <option value="password">Username and password</option>
                <option value="none">None</option>
              </select>
            </label>
            <template v-for="field in connection(s).fields" :key="field.key">
              <label
                >{{ field.label }}
                <input
                  v-model="s.values[field.key]"
                  :type="field.secret ? 'password' : 'text'"
                  :autocomplete="field.secret ? 'new-password' : 'off'"
                  :placeholder="field.placeholder"
                  spellcheck="false"
                  autocapitalize="off"
                />
              </label>
              <label v-if="field.key === 'host' || field.key === 'endPoint'"
                >Port
                <input
                  v-model.number="s.port"
                  type="number"
                  min="1"
                  max="65535"
                  :placeholder="String(connection(s).port)"
                />
              </label>
            </template>
            <label v-if="s.type === 'redis'"
              >Database index
              <input v-model.number="s.databaseIndex" type="number" min="0" placeholder="0" />
            </label>
            <label v-if="connection(s).tls"
              >TLS
              <select v-model="s.tls">
                <option value="">Driver default</option>
                <option value="disable">Disabled</option>
                <option value="require">Require TLS</option>
                <option value="verify-ca">Verify CA</option>
                <option value="verify-full">Verify full</option>
              </select>
            </label>
            <label v-if="s.type === 's3' || s.type === 'minio'" class="choice">
              <input v-model="s.pathStyle" type="checkbox" />Path-style requests
            </label>
          </div>
          <div class="source-footer">
            <label>Variable prefix<input v-model.trim="s.prefix" spellcheck="false" /></label>
            <small
              >Leave required fields blank to fill them in bootstrap.env later. Empty optional
              fields are skipped.</small
            >
            <button class="remove" @click="removeSource(p.id, s.id)">Remove source</button>
          </div>
        </div>
        <button class="add" @click="addSource(p)">+ Add datasource</button>
      </div>
      <button
        class="add"
        @click="
          setup.projects.push({
            id: nextId++,
            name: 'Workspace ' + (setup.projects.length + 1),
            sources: [],
          })
        "
      >
        + Add workspace
      </button>
      <small>Removing a workspace or datasource removes its grants from this draft.</small>
    </div>
    <div v-else-if="section === 'Roles'" class="fields">
      <div v-for="role in setup.roles" :key="role.id" class="block-fields">
        <div class="row">
          <label>Role name<input v-model="role.name" maxlength="255" /></label>
          <button class="remove" @click="removeRole(role.id)">Remove</button>
        </div>
        <small>Slug · {{ slug(role.name) || 'Missing' }}</small>
        <div class="row nested" v-for="(grant, index) in role.grants" :key="index">
          <label
            >Workspace<select v-model="grant.project" @change="grant.source = 0">
              <option v-for="p in setup.projects" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select></label
          >
          <label
            >Datasources<select v-model="grant.source">
              <option :value="0">All</option>
              <option
                v-for="s in setup.projects.find((p) => p.id === grant.project)?.sources"
                :key="s.id"
                :value="s.id"
              >
                {{ s.name }}
              </option>
            </select></label
          >
          <label
            >Access<select v-model="grant.level">
              <option value="read">Read</option>
              <option value="write">Write</option>
            </select></label
          >
          <button class="remove" @click="role.grants.splice(index, 1)">Remove grant</button>
        </div>
        <button
          class="add"
          :disabled="!setup.projects.length"
          @click="
            role.grants.push({ project: setup.projects[0]?.id ?? 0, source: 0, level: 'read' })
          "
        >
          + Add grant
        </button>
      </div>
      <button
        class="add"
        @click="
          setup.roles.push({ id: nextId++, name: 'Role ' + (setup.roles.length + 1), grants: [] })
        "
      >
        + Add role
      </button>
      <small
        >Workspace write includes management of users and datasources. The built-in Admin role has
        full access.</small
      >
    </div>
    <div v-else class="fields">
      <div v-for="user in setup.users" :key="user.id" class="block-fields">
        <div class="row">
          <label>Name<input v-model="user.name" maxlength="255" /></label>
          <label
            >Email<input
              v-model="user.email"
              type="email"
              maxlength="255"
              placeholder="name@example.com"
          /></label>
          <button class="remove" @click="setup.users = setup.users.filter((u) => u.id !== user.id)">
            Remove
          </button>
        </div>
        <div class="row">
          <label
            >Initial password
            <input
              v-model="user.initialPassword"
              type="password"
              autocomplete="new-password"
              placeholder="Set on server"
              minlength="8"
            />
          </label>
          <label
            >Initial password variable<input v-model.trim="user.passwordEnv" autocomplete="off"
          /></label>
          <label
            >API key variable (optional)<input
              v-model.trim="user.keyEnv"
              placeholder="CI_TOKEN"
              autocomplete="off"
          /></label>
        </div>
        <small v-if="user.keyEnv"
          >This key has no expiry. Supply a random base64url token of at least 43 characters.</small
        >
        <fieldset>
          <legend>Roles</legend>
          <label class="choice"
            ><input type="checkbox" v-model="user.roles" :value="0" />Admin</label
          >
          <label class="choice" v-for="role in setup.roles" :key="role.id"
            ><input type="checkbox" v-model="user.roles" :value="role.id" />{{ role.name }}</label
          >
        </fieldset>
      </div>
      <button class="add" @click="addUser">+ Add user</button>
      <small
        >Choose at least eight characters or set the password on your server. It only applies to new
        accounts.</small
      >
    </div>
    <div class="output">
      <label class="choice">
        <input v-model="inlineSecrets" type="checkbox" />
        Include entered passwords, keys and URIs in bootstrap.json
      </label>
      <small v-if="inlineSecrets"
        >Anyone with the JSON file can read the credentials. Keep it private.</small
      >
      <small v-else
        >Passwords, keys and connection URIs go in the private bootstrap.env file.</small
      >
      <div class="row">
        <div class="file-tabs" aria-label="Output file">
          <button
            v-for="(name, key) of files"
            v-show="output[key]"
            :key="key"
            :aria-pressed="selected === key"
            @click="selected = key"
          >
            {{ name }}
          </button>
        </div>
        <button class="add" :disabled="!!output.issues.length" @click="copy">Copy</button>
        <button class="download" :disabled="!!output.issues.length" @click="download">
          Download
        </button>
      </div>
      <div v-if="output.issues.length" role="alert">
        <div v-for="issue in output.issues" :key="issue">{{ issue }}</div>
      </div>
      <small v-else-if="output.missing.length"
        >Fill in {{ output.missing.join(', ') }} in bootstrap.env before starting.</small
      >
      <small v-if="feedback" role="status">{{ feedback }}</small>
      <div v-if="sensitive" class="row">
        <button class="add" :aria-pressed="reveal" @click="reveal = !reveal">
          {{ reveal ? 'Hide' : 'Show' }} secrets
        </button>
        <small>Copy and download include the actual values.</small>
      </div>
      <pre tabindex="0">{{ preview }}</pre>
    </div>
  </div>
</template>

<style scoped>
.generator {
  --vp-c-brand-1: var(--color-primary-600);
  --vp-c-brand-soft: #d6347214;
  border: 1px solid var(--vp-c-divider);
  border-radius: 16px;
  overflow: hidden;
  font-size: 14px;
  line-height: 1.55;
  margin: 1.5rem 0;
}
:global(.dark .generator) {
  --vp-c-brand-1: #efaec7;
}
.switches,
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.625rem;
  align-items: end;
}
.switches {
  border-bottom: 1px solid var(--vp-c-divider);
  padding: 0.75rem 1rem;
}
.switches button,
.file-tabs button {
  padding: 0.375rem 0.625rem;
  border-radius: 7px;
  color: var(--vp-c-text-2);
}
.switches span {
  font-size: 12px;
  margin-left: 0.25rem;
}
.switches [aria-pressed='true'],
.file-tabs [aria-pressed='true'] {
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
  font-weight: 650;
}
.fields,
.output,
.block-fields,
.nested {
  display: grid;
  gap: 0.875rem;
  min-width: 0;
}
.fields,
.output {
  padding: 1.25rem;
}
.block-fields {
  border-bottom: 1px solid var(--vp-c-divider);
  padding-bottom: 1rem;
  gap: 0.625rem;
}
.nested,
.output {
  background: var(--vp-c-bg-soft);
}
.nested {
  padding: 0.875rem;
  border-radius: 10px;
}
.connections,
.source-footer {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: end;
  gap: 0.75rem 0.625rem;
  border-top: 1px solid var(--vp-c-divider);
  padding-top: 0.75rem;
}
.source-footer {
  grid-template-columns: minmax(7rem, 1fr) 2fr auto;
  align-items: center;
  gap: 1rem;
}
.source-footer .remove {
  justify-self: end;
}
@media (max-width: 640px) {
  .connections,
  .source-footer {
    grid-template-columns: minmax(0, 1fr);
  }
  .nested > .row label {
    min-width: 100%;
  }
}
label,
legend {
  display: block;
  font-size: 13px;
  font-weight: 550;
}
.row label {
  min-width: 7rem;
  flex: 1;
}
input:not([type='checkbox']),
select {
  display: block;
  width: 100%;
  min-width: 0;
  padding: 0.45rem 0.6rem;
  font-size: 14px;
  margin-top: 0.375rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 7px;
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font-weight: 400;
  appearance: auto;
}
.generator :focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}
.choice {
  display: inline-flex;
  gap: 0.375rem;
  margin: 0.375rem 1rem 0 0;
  align-items: center;
  overflow-wrap: anywhere;
}
input[type='checkbox'] {
  accent-color: var(--vp-c-brand-1);
}
button {
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
.remove {
  padding: 0.5rem 0.25rem;
  color: var(--vp-c-text-2);
}
.remove:hover {
  color: var(--vp-c-danger-1);
}
.add {
  color: var(--vp-c-brand-1);
  text-align: left;
  justify-self: start;
}
.add:hover {
  text-decoration: underline;
}
small {
  overflow-wrap: anywhere;
  color: var(--vp-c-text-2);
  font-size: 12px;
}
.output .row {
  align-items: center;
}
.file-tabs {
  display: flex;
  flex-wrap: wrap;
  margin-right: auto;
  gap: 0.125rem;
}
.file-tabs button {
  font-family: var(--vp-font-family-mono);
  font-size: 12px;
}
.download {
  color: white;
  background: #b2245b;
  border-radius: 8px;
  padding: 0.45rem 0.85rem;
  text-decoration: none;
}
.download:hover:not(:disabled) {
  background: #841b43;
}
.output pre {
  font-size: 12px;
  white-space: pre;
  line-height: 1.65;
  overflow: auto;
  max-height: 22rem;
  margin: 0;
}
[role='alert'] {
  color: var(--vp-c-danger-1);
  font-size: 13px;
}
</style>
