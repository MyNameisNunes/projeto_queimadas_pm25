// Copia o frontend compartilhado (apps/web) para o app de destino.
//   node scripts/sincronizar-web.mjs           -> só atualiza apps/web/vendor
//   node scripts/sincronizar-web.mjs desktop   -> apps/desktop/web
//   node scripts/sincronizar-web.mjs mobile    -> apps/mobile/www
//   node scripts/sincronizar-web.mjs site      -> apps/site (publicado no GitHub Pages)
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APPS = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(APPS, 'web');
const MODULOS = join(WEB, 'node_modules');
const DESTINOS = {
    desktop: join(APPS, 'desktop', 'web'),
    mobile: join(APPS, 'mobile', 'www'),
    site: join(APPS, 'site'),
};

// Bibliotecas servidas localmente para o app funcionar sem CDN
const VENDOR = [
    ['leaflet/dist/leaflet.js', 'leaflet/leaflet.js'],
    ['leaflet/dist/leaflet.css', 'leaflet/leaflet.css'],
    ['leaflet/dist/images', 'leaflet/images'],
    ['chart.js/dist/chart.umd.js', 'chart.js/chart.umd.js'],
    ['papaparse/papaparse.min.js', 'papaparse/papaparse.min.js'],
];

if (!existsSync(MODULOS)) {
    console.error('Dependências do frontend ausentes. Rode antes: npm install --prefix apps/web');
    process.exit(1);
}

const vendor = join(WEB, 'vendor');
rmSync(vendor, { recursive: true, force: true });
for (const [origem, destino] of VENDOR) {
    mkdirSync(dirname(join(vendor, destino)), { recursive: true });
    cpSync(join(MODULOS, origem), join(vendor, destino), { recursive: true });
}

const alvo = process.argv[2];
if (alvo) {
    const destino = DESTINOS[alvo];
    if (!destino) {
        console.error(`Destino desconhecido: ${alvo}. Use: ${Object.keys(DESTINOS).join(' | ')}`);
        process.exit(1);
    }
    const ignorar = new Set(['node_modules', 'package.json', 'package-lock.json']);
    rmSync(destino, { recursive: true, force: true });
    cpSync(WEB, destino, {
        recursive: true,
        filter: origem => !ignorar.has(origem.slice(WEB.length + 1).split(/[\\/]/)[0]),
    });
    console.log(`Frontend copiado para ${destino}`);
} else {
    console.log('apps/web/vendor atualizado');
}
