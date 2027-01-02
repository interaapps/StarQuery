import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitepress'

export default defineConfig({
  title: 'StarQuery',
  description: 'Tasteful data tools. Serious control.',
  cleanUrls: true,
  lastUpdated: true,
  vite: {
    plugins: [tailwindcss()],
  },
  head: [
    ['link', { rel: 'icon', href: '/logo.svg' }],
    ['meta', { name: 'theme-color', content: '#d63472' }],
  ],
  themeConfig: {
    logo: '/big-logo.svg',
    siteTitle: 'StarQuery',
    nav: [
      { text: 'Guide', link: '/guide/getting-started' },
      { text: 'Self-hosting', link: '/deploy/hosted' },
      { text: 'Reference', link: '/reference/configuration' },
    ],
    sidebar: {
      '/guide/': [
        {
          text: 'Essentials',
          items: [
            { text: 'Getting Started', link: '/guide/getting-started' },
            { text: 'Runtime Modes', link: '/guide/runtime-modes' },
            { text: 'Workspace', link: '/guide/workspace' },
            { text: 'Datasources', link: '/guide/datasources' },
          ],
        },
        {
          text: 'SQL and data',
          items: [
            { text: 'SQL editor', link: '/guide/sql-editor' },
            { text: 'Tables and results', link: '/guide/tables-and-results' },
            { text: 'Database tools', link: '/guide/database-tools' },
            { text: 'Imports and exports', link: '/reference/exports' },
          ],
        },
        {
          text: 'Interfaces and automation',
          items: [
            { text: 'Interfaces', link: '/guide/interfaces' },
            { text: 'Workflows', link: '/guide/workflows' },
            { text: 'MCP and the desktop agent', link: '/guide/mcp' },
          ],
        },
        {
          text: 'Run StarQuery',
          items: [
            { text: 'Electron Desktop', link: '/guide/electron' },
            { text: 'Development', link: '/guide/development' },
          ],
        },
      ],
      '/deploy/': [
        {
          text: 'Deployment',
          items: [
            { text: 'Hosted', link: '/deploy/hosted' },
            { text: 'Docker', link: '/deploy/docker' },
            { text: 'Upgrade StarQuery', link: '/deploy/upgrading' },
            { text: 'Initial config generator', link: '/deploy/initial-config' },
            { text: 'OpenID Connect (OIDC)', link: '/deploy/oidc' },
            { text: 'Hosted Configuration', link: '/deploy/hosted-configuration' },
          ],
        },
      ],
      '/reference/': [
        {
          text: 'Reference',
          items: [
            { text: 'Configuration', link: '/reference/configuration' },
            { text: 'Permissions', link: '/reference/permissions' },
            { text: 'Imports and exports', link: '/reference/exports' },
          ],
        },
      ],
    },
    search: {
      provider: 'local',
    },
    outline: {
      level: [2, 3],
    },
    footer: {
      message: 'Tasteful data tools.',
      copyright: '<a href="https://interaapps.de">InteraApps</a>',
    },
  },
})
