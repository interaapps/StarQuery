import { Client } from 'minio'
import { createClient } from 'redis'

const password = process.env.DEV_PASSWORD
const products = [
  { sku: 'LAP-14-PRO', name: 'StarQuery Laptop Pro 14', category: 'hardware', price: 1499, stock: 12 },
  { sku: 'MON-27-IPS', name: 'Nebula Monitor 27', category: 'hardware', price: 329.9, stock: 24 },
  { sku: 'DOCK-USB-C', name: 'Orbit USB-C Dock', category: 'accessories', price: 119.5, stock: 50 },
  { sku: 'MOU-WL-ERG', name: 'Comet Ergonomic Mouse', category: 'accessories', price: 59.99, stock: 80 },
]

async function seedS3() {
  const s3 = new Client({ endPoint: 'minio', port: 9000, useSSL: false, accessKey: 'starquery', secretKey: password })
  const bucket = 'starquery-demo'
  if (!(await s3.bucketExists(bucket))) await s3.makeBucket(bucket)

  async function addFile(key, body, type) {
    try {
      await s3.statObject(bucket, key)
      return
    } catch (error) {
      if (!['NotFound', 'NoSuchKey'].includes(error.code)) throw error
    }
    await s3.putObject(bucket, key, Buffer.from(body), { 'Content-Type': type })
  }

  await addFile('products.json', JSON.stringify(products, null, 2), 'application/json')
  const rows = products.map(({ sku, stock }) => `${sku},${stock}`)
  await addFile('reports/inventory.csv', ['sku,stock', ...rows, ''].join('\n'), 'text/csv')
}

async function seedRedis() {
  const redis = createClient({ socket: { host: 'redis', reconnectStrategy: false }, password })
  await redis.connect()
  try {
    await redis.set('demo:welcome', 'Hello from StarQuery!', { NX: true })
    for (const product of products) {
      await redis.hSetNX('demo:stock', product.sku, String(product.stock))
    }
  } finally {
    await redis.close()
  }
}

async function seedSearch() {
  const authorization = 'Basic ' + Buffer.from('elastic:' + password).toString('base64')
  for (const product of products) {
    const response = await fetch(`http://elasticsearch:9200/products/_create/${product.sku}?refresh=true`, {
      method: 'PUT',
      headers: { authorization, 'content-type': 'application/json' },
      body: JSON.stringify(product),
    })
    // Existing documents may have been edited in the UI.
    if (!response.ok && response.status !== 409) throw new Error(`Elasticsearch returned ${response.status}`)
  }
}

await Promise.all([seedS3(), seedRedis(), seedSearch()])
console.log('Development fixtures ready in S3, Redis and Elasticsearch.')
