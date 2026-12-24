import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
export default defineConfig({
  plugins: [tailwindcss(), {
    name: 'offline-shell',
    generateBundle(_, bundle) {
      const paths = Object.keys(bundle).map(name => '/' + name)
      const source = readFileSync('public/sw.js', 'utf8')
      const version = createHash('sha256').update(source + paths.join()).digest('hex').slice(0,12)
      this.emitFile({type:'asset', fileName:'sw.js', source:source.replace("'dev'", JSON.stringify(version)).replace('/* bundle */', paths.map(path=>JSON.stringify(path)+',').join(''))})
    }
  }]
})
