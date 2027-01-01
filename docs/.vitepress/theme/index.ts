import DefaultTheme from 'vitepress/theme'
import { useData, type Theme } from 'vitepress'
import { h } from 'vue'
import InstallNavButton from './components/InstallNavButton.vue'
import GitHubStarButton from './components/GitHubStarButton.vue'
import DocsButton from './components/DocsButton.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  Layout: () => {
    const { frontmatter } = useData()
    return h(DefaultTheme.Layout, null, {
      'nav-bar-content-after': () =>
        h('div', { class: 'hidden md:flex md:items-center md:gap-3' }, [
          h(GitHubStarButton),
          frontmatter.value.layout === 'home' ? null : h(InstallNavButton),
        ]),
    })
  },
  enhanceApp({ app }) {
    app.component('DocsButton', DocsButton)
  },
} satisfies Theme
