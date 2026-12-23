const express = require('express')
const type = (t) => ({ type: t })
const text = type('string'),
  number = type('integer'),
  bool = type('boolean')
const options = (...values) => ({ type: 'string', enum: values })
const stop = { type: 'integer', minimum: 0, maximum: 7 }
const object = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
})
const json = (schema) => ({ 'application/json': { schema } })
const spec = {
  openapi: '3.0.3',
  info: {
    title: 'Dispatch API',
    version: '1.0.0',
    description:
      'Local ride simulation. Use POST /guest and enter the token in Authorize. Try it out updates the running database.',
  },
  components: {
    securitySchemes: {
      session: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      operator: { type: 'http', scheme: 'bearer' },
    },
  },
  paths: {},
}
function add(path, method, summary, security, result, input, description) {
  const op = {
    summary,
    description,
    security: security ? [{ [security]: [] }] : [],
    responses: {
      200: { description: 'Success', content: json(result) },
      400: { description: 'Invalid request or ride state' },
      503: { description: 'Worker unavailable. Verify current state before retrying.' },
    },
  }
  if (security) op.responses[security === 'operator' ? 403 : 401] = { description: 'Access denied' }
  if (input) op.requestBody = { required: true, content: json(input) }
  spec.paths[path] = { [method]: op }
}
const token = object({ token: text })
const trip = { from: stop, to: stop, demo: bool }
add(
  '/health',
  'get',
  'Check worker availability',
  null,
  object({
    gateway: number,
    services: type('object'),
    database: text,
    stack: bool,
    offline: { type: 'array', items: text },
  }),
)
add('/guest', 'post', 'Start a guest ride session', null, token)
add(
  '/auth',
  'post',
  'Register or sign in',
  null,
  token,
  object(
    {
      name: text,
      password: { type: 'string', format: 'password', minLength: 8 },
      signup: bool,
      role: options('driver', 'rider'),
    },
    ['name', 'password'],
  ),
  'Registration requires signup=true and a role.',
)
add(
  '/api/state',
  'get',
  'Get your rides, stops and online drivers',
  'session',
  object({
    now: number,
    user: type('object'),
    rides: { type: 'array', items: type('object') },
    nextBefore: { type: 'integer', nullable: true },
    earnings: number,
    due: { type: 'object', nullable: true },
    places: { type: 'array', items: { type: 'array', items: {} } },
    drivers: { type: 'array', items: type('object') },
  }),
)
spec.paths['/api/state'].get.parameters = [{
  name: 'before', in: 'query', schema: { type: 'integer', minimum: 1 },
  description: 'Use nextBefore for the next ten finished rides. Active trips and unpaid checkout remain available on every page.',
}]
add(
  '/api/quote',
  'post',
  'Get a 60-second fare quote',
  'session',
  object({
    id: text,
    fare: number,
    expires: number,
    road: type('object'),
    multiplier: type('number'),
  }),
  object(trip),
  'Use different stop indexes from /api/state. The latest quote replaces the previous one.',
)
add(
  '/api/action',
  'post',
  'Book, cancel, change availability or advance a ride',
  'session',
  object({ ok: bool }),
  {
    oneOf: [
      object({ action: options('book'), ...trip, quote: text, method: options('cash', 'online') }, [
        'action',
        'from',
        'to',
        'demo',
        'quote',
      ]),
      object({ action: options('location'), from: stop, online: bool }),
      object({
        action: options('cancel', 'reject', 'Offered', 'Accepted', 'Arrived', 'Riding'),
        id: number,
      }),
    ],
  },
  'Use the quote id when booking. Drivers submit the current ride status to advance one stage. Riders can cancel before departure.',
)
add('/api/chat', 'post', 'Ask your simulated driver a question', 'session',
  object({ reply: text }), object({ id: number, message: { type: 'string', maxLength: 240 } }))
add(
  '/api/payment',
  'post',
  'Simulate an online payment',
  'session',
  object({ ref: text, outcome: options('Paid', 'Failed'), time: number }),
  object({ id: number, outcome: options('Paid', 'Failed') }),
  'Only the rider can settle a completed online demo ride. Repeated success returns the original reference.',
)
add(
  '/admin/summary',
  'get',
  'Read aggregate operational statistics',
  'operator',
  type('object'),
  null,
  'Requires operator access from the local startup terminal.',
)
module.exports = (app) => {
  app.get('/openapi.json', (req, res) => res.json(spec))
  let assets
  try {
    assets = require('swagger-ui-dist').getAbsoluteFSPath()
  } catch {}
  if (assets) app.use('/swagger-assets', express.static(assets))
  const fallback = Object.entries(spec.paths)
    .map(([path, methods]) => {
      const [method, op] = Object.entries(methods)[0]
      return (
        '<details><summary>' +
        method.toUpperCase() +
        ' ' +
        path +
        ' — ' +
        op.summary +
        '</summary><pre>' +
        JSON.stringify(op, null, 2) +
        '</pre></details>'
      )
    })
    .join('')
  app.get('/swagger-init.js', (req, res) =>
    res.type('js').send('SwaggerUIBundle({dom_id:"#api",url:"/openapi.json",validatorUrl:null})'))
  app.get('/docs', (req, res) =>
    res
      .type('html')
      .send(
        '<!doctype html><meta charset="utf-8"><title>Dispatch API</title>' +
          (assets
            ? '<link rel="stylesheet" href="/swagger-assets/swagger-ui.css"><div id="api"></div><script src="/swagger-assets/swagger-ui-bundle.js"></script><script src="/swagger-init.js"></script>'
            : '<style>body{font:16px system-ui;max-width:960px;margin:5% auto;padding:20px}details{padding:18px;border-bottom:1px solid #ddd}summary{cursor:pointer}pre{overflow:auto}</style><h1>Dispatch API</h1><a href="/openapi.json">OpenAPI JSON</a><p>Offline reference · Install swagger-ui-dist for interactive requests.</p>' +
              fallback),
      ),
  )
}
