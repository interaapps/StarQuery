// Exercise the same Vite proxy and authenticated API as the browser.
import assert from 'node:assert/strict'

const url = `http://127.0.0.1:${process.env.STARQUERY_DEV_WEB_PORT || 5174}/api`
const password = process.env.STARQUERY_DEV_PASSWORD || 'starquery-dev'

async function api(path, token, body, expected = 200) {
  const response = await fetch(url + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body && { 'content-type': 'application/json' }),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  })
  const result = await response.json()
  assert.equal(response.status, expected, `${path}: HTTP ${response.status} ${result.error ?? ''}`)
  return result
}

async function checkAccount(email, reader) {
  const { token } = await api('/auth/login', null, { email, password, storage: 'session' })
  try {
    const projects = await api('/projects', token)
    const project = projects.find((item) => item.slug === 'development')
    assert.ok(project, 'Development project is missing')
    const base = `/projects/${project.id}/sources`
    const sources = await api(base, token)
    for (const type of ['mysql', 'postgres', 's3', 'redis', 'elasticsearch']) {
      const source = sources.find((item) => item.type === type)
      assert.ok(source, `Missing ${type} datasource`)
      const path = `${base}/${source.id}`
      if (type === 'mysql' || type === 'postgres') {
        const page = await api(path + '/tables/products/rows', token)
        assert.ok(page.rows.length, `No products in ${type}`)
        await api(path + '/query', token, { query: 'SELECT 1' }, reader ? 403 : 200)
      } else if (type === 'elasticsearch') {
        const result = await api(path + '/elasticsearch/search', token, { index: 'products', body: {} })
        assert.ok(result.hits.length, 'Empty products index')
      } else {
        const query = type === 's3' ? '?path=starquery-demo/' : ''
        const listing = await api(path + '/resources' + query, token)
        assert.ok(listing.items.length, `No items in ${type}`)
      }
      console.log(`${email} • ${source.name} OK`)
    }
  } finally {
    await api('/auth/logout', token, {})
  }
}

await checkAccount('admin@example.com', false)
await checkAccount('reader@example.com', true)
