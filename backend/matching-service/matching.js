const { randomUUID } = require('node:crypto')

async function withLock(redis, key, work) {
  const token = randomUUID()
  if (!(await redis.set(key, token, { NX: true, PX: 15000 }))) return false
  try {
    return await work()
  } finally {
    await redis.eval(
      "if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) end return 0",
      { keys: [key], arguments: [token] },
    )
  }
}

async function ensureTopic(admin, topic) {
  await admin.connect()
  try {
    if ((await admin.listTopics()).includes(topic)) return
    await admin.createTopics({
      topics: [{ topic, numPartitions: 1, replicationFactor: 1 }],
      waitForLeaders: true,
    })
  } finally {
    await admin.disconnect()
  }
}

async function start({ read, assign, places, scope }) {
  const redis = require('redis').createClient({
    url: process.env.DISPATCH_REDIS_URL || 'redis://127.0.0.1:16379',
    disableOfflineQueue: true,
  })
  redis.on('error', () => console.error('Redis unavailable'))
  await redis.connect()
  const { Kafka, logLevel } = require('kafkajs')
  const kafka = new Kafka({
    clientId: 'dispatch',
    brokers: [process.env.DISPATCH_KAFKA_BROKER || '127.0.0.1:19092'],
    logLevel: logLevel.ERROR,
  })
  const topic = 'dispatch.search.' + scope
  const admin = kafka.admin()
  await ensureTopic(admin, topic)
  const producer = kafka.producer()
  const consumer = kafka.consumer({ groupId: 'matching-' + scope })
  await producer.connect()
  await consumer.connect()
  await consumer.subscribe({ topic, fromBeginning: true })
  async function handle(id) {
    const s = await read()
    const ride = s.rides.find((r) => r.id === id && r.status === 'Searching')
    if (!ride) return
    const members = s.users
      .filter((u) => u.role === 'driver' && u.online && u.bot === ride.demo)
      .map((u) => ({ member: String(u.id), longitude: places[u.at][2], latitude: places[u.at][1] }))
    if (!members.length) return
    const geo = 'dispatch:geo:' + randomUUID()
    await redis.multi().geoAdd(geo, members).expire(geo, 30).exec()
    const [, latitude, longitude] = places[ride.from]
    const ids = await redis.geoSearch(
      geo,
      { longitude, latitude },
      { radius: 15, unit: 'km' },
      { SORT: 'ASC' },
    )
    const candidates = ids
      .map(Number)
      .filter(
        (uid) =>
          !ride.skipped.includes(uid) &&
          !s.rides.some((r) => r.driver === uid && !['Cancelled', 'Completed'].includes(r.status)),
      )
    for (const uid of candidates) {
      if (await withLock(redis, 'dispatch:' + scope + ':driver:' + uid, () => assign(id, uid)))
        break
    }
  }
  await consumer.run({
    eachMessage: async ({ message }) => {
      try {
        await handle(Number(message.value.toString()))
      } catch {
        console.error('Match deferred until next search retry')
      }
    },
  })
  const sent = new Map()
  return async (rides) => {
    const searching = rides.filter((r) => r.status === 'Searching')
    for (const id of sent.keys()) if (!searching.some((r) => r.id === id)) sent.delete(id)
    for (const r of searching) {
      if (Date.now() - (sent.get(r.id) || 0) < 5000) continue
      await producer.send({ topic, messages: [{ key: String(r.id), value: String(r.id) }] })
      sent.set(r.id, Date.now())
    }
  }
}
module.exports = { start, withLock, ensureTopic }
