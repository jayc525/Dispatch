const fs = require('node:fs')
const dir = 'node_modules/leaflet/dist/'
const maps = fs.existsSync(dir + 'leaflet.js')
if (maps) {
  for (const name of ['leaflet.js', 'leaflet.css']) fs.copyFileSync(dir + name, 'public/' + name)
}
require('esbuild').buildSync({
  entryPoints: ['frontend/App.jsx'],
  bundle: true,
  minify: true,
  outfile: 'public/app.js',
  define: { HAS_MAP: JSON.stringify(maps) },
})
