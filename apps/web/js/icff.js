// Cálculo do Índice de Criticidade Fogo-Fumaça (ICFF) no navegador.
// Reproduz o /processar do app.py (Flask) para o site funcionar sem servidor.
// Também roda no Node (module.exports) para os testes de paridade com o Python.
(function (raiz, fabrica) {
    if (typeof module === 'object' && module.exports) {
        module.exports = fabrica(require('papaparse'));
    } else {
        raiz.ICFF = fabrica(raiz.Papa);
    }
})(typeof self !== 'undefined' ? self : this, function (Papa) {
    const LIMITE_OMS = 15.0;
    const MAX_PONTOS_MAPA = 2000;

    // ---------- Leitura dos arquivos ----------

    function lerCsv(texto, rotulo) {
        const resultado = Papa.parse(texto.trim(), { header: true, skipEmptyLines: true, delimitersToGuess: [';', ',', '\t', '|'] });
        if (!resultado.meta.fields || resultado.meta.fields.length < 2) {
            throw new Error(`Não consegui ler as colunas do CSV de ${rotulo}.`);
        }
        return { linhas: resultado.data, colunas: resultado.meta.fields };
    }

    // 'PM2.5' -> 'pm25', 'pm2_5_forecast_0' -> 'pm25forecast0', 'Latitude' -> 'latitude' (igual ao app.py)
    function normalizar(nome) {
        return String(nome).toLowerCase().replace(/[^a-z0-9]/g, '');
    }

    // Mesma regra do Flask: primeira coluna cujo nome normalizado é aceito
    function acharColuna(colunas, aceita, rotulo, descricao) {
        const coluna = colunas.find(c => aceita(normalizar(c)));
        if (coluna === undefined) {
            throw new Error(`O CSV de ${rotulo} não tem coluna de ${descricao}. Colunas encontradas: ${colunas.join(', ')}`);
        }
        return coluna;
    }

    // Aceita AAAA-MM-DD, AAAA/MM/DD (com ou sem hora) e DD/MM/AAAA (padrão brasileiro)
    function lerData(valor, rotulo) {
        const texto = String(valor ?? '').trim();
        let m = texto.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
        if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
        m = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
        if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
        throw new Error(`Data em formato desconhecido no CSV de ${rotulo}: "${texto}". Use AAAA-MM-DD ou DD/MM/AAAA.`);
    }

    // Aceita ponto ou vírgula decimal; vazio ou inválido vira NaN (ignorado na média, como no pandas)
    function lerNumero(valor) {
        const texto = String(valor ?? '').trim().replace(',', '.');
        return texto === '' ? NaN : Number(texto);
    }

    // ---------- Estatística zonal ----------

    function poligonosDoGeojson(geojson) {
        const geometrias = [];
        const coletar = obj => {
            if (!obj) return;
            if (obj.type === 'FeatureCollection') obj.features.forEach(coletar);
            else if (obj.type === 'Feature') coletar(obj.geometry);
            else if (obj.type === 'GeometryCollection') obj.geometries.forEach(coletar);
            else if (obj.type === 'Polygon') geometrias.push(obj.coordinates);
            else if (obj.type === 'MultiPolygon') geometrias.push(...obj.coordinates);
        };
        coletar(geojson);
        if (geometrias.length === 0) throw new Error('O GeoJSON não tem nenhum polígono.');
        return geometrias;
    }

    // Ray casting; anel 0 é o contorno externo, os demais são buracos
    function dentroDoAnel(x, y, anel) {
        let dentro = false;
        for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
            const [xi, yi] = anel[i];
            const [xj, yj] = anel[j];
            if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
        }
        return dentro;
    }

    function dentroDaZona(lon, lat, poligonos) {
        return poligonos.some(([externo, ...buracos]) =>
            dentroDoAnel(lon, lat, externo) && !buracos.some(b => dentroDoAnel(lon, lat, b)));
    }

    // ---------- Estatística ----------

    function media(valores) {
        return valores.reduce((s, v) => s + v, 0) / valores.length;
    }

    function variaNaSerie(valores) {
        return valores.some(v => v !== valores[0]);
    }

    function logGama(x) {
        const c = [76.18009172947146, -86.50532032941677, 24.01409824083091,
            -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
        let y = x;
        const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
        let s = 1.000000000190015;
        for (const ci of c) s += ci / ++y;
        return -t + Math.log((2.5066282746310005 * s) / x);
    }

    // Fração contínua da beta incompleta (Numerical Recipes, betacf)
    function fracaoBeta(a, b, x) {
        const MIN = 1e-300;
        let c = 1;
        let d = 1 - ((a + b) * x) / (a + 1);
        if (Math.abs(d) < MIN) d = MIN;
        d = 1 / d;
        let h = d;
        for (let m = 1; m <= 300; m++) {
            const m2 = 2 * m;
            let aa = (m * (b - m) * x) / ((a - 1 + m2) * (a + m2));
            d = 1 + aa * d; if (Math.abs(d) < MIN) d = MIN;
            c = 1 + aa / c; if (Math.abs(c) < MIN) c = MIN;
            d = 1 / d; h *= d * c;
            aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + 1 + m2));
            d = 1 + aa * d; if (Math.abs(d) < MIN) d = MIN;
            c = 1 + aa / c; if (Math.abs(c) < MIN) c = MIN;
            d = 1 / d;
            const delta = d * c;
            h *= delta;
            if (Math.abs(delta - 1) < 3e-16) break;
        }
        return h;
    }

    // Beta incompleta regularizada I_x(a, b)
    function betaRegularizada(x, a, b) {
        if (x <= 0) return 0;
        if (x >= 1) return 1;
        const bt = Math.exp(logGama(a + b) - logGama(a) - logGama(b) + a * Math.log(x) + b * Math.log(1 - x));
        return x < (a + 1) / (a + b + 2)
            ? (bt * fracaoBeta(a, b, x)) / a
            : 1 - (bt * fracaoBeta(b, a, 1 - x)) / b;
    }

    // Pearson com p-valor bilateral (equivale ao scipy.stats.pearsonr)
    function pearson(x, y) {
        const n = x.length;
        const mx = media(x);
        const my = media(y);
        let sxy = 0, sxx = 0, syy = 0;
        for (let i = 0; i < n; i++) {
            sxy += (x[i] - mx) * (y[i] - my);
            sxx += (x[i] - mx) ** 2;
            syy += (y[i] - my) ** 2;
        }
        const r = Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
        const gl = n - 2;
        const p = Math.abs(r) === 1 ? 0 : betaRegularizada(gl / (gl + (r * r * gl) / (1 - r * r)), gl / 2, 0.5);
        return { r, p };
    }

    // toFixed arredonda o valor binário exato, como o round() do Python (99.345 -> 99.34)
    function arredondar(valor, casas) {
        return Number(valor.toFixed(casas));
    }

    function classificar(ec) {
        if (ec < 2.0) return { nivel: 'Baixo', cor: '#198754' };
        if (ec < 5.0) return { nivel: 'Moderado', cor: '#ffc107' };
        if (ec < 10.0) return { nivel: 'Alto', cor: '#fd7e14' };
        return { nivel: 'Crítico', cor: '#dc3545' };
    }

    // ---------- Processamento (mesma sequência do app.py) ----------

    function calcular({ pm25Texto, focosTexto, geojsonTexto }) {
        // 1. PM2.5 diário (média das medições do dia)
        const pm = lerCsv(pm25Texto, 'PM2.5');
        const colDataPm = acharColuna(pm.colunas, n => n.includes('data'), 'PM2.5', 'data');
        const colValPm = acharColuna(pm.colunas, n => n.includes('pm25') || n.includes('mp25'), 'PM2.5', 'PM2.5');
        // Soma compensada (Kahan), a mesma do groupby().mean() do pandas, para arredondar igual ao Flask
        const somaPm = new Map();
        pm.linhas.forEach(linha => {
            const data = lerData(linha[colDataPm], 'PM2.5');
            const valor = lerNumero(linha[colValPm]);
            const acc = somaPm.get(data) || { soma: 0, comp: 0, n: 0 };
            if (!Number.isNaN(valor)) {
                const y = valor - acc.comp;
                const t = acc.soma + y;
                acc.comp = (t - acc.soma) - y;
                acc.soma = t;
                acc.n += 1;
            }
            somaPm.set(data, acc);
        });

        // 2. Focos, filtrados pela zona quando há GeoJSON
        const focos = lerCsv(focosTexto, 'focos');
        const colDataFoco = acharColuna(focos.colunas, n => n.includes('data'), 'focos', 'data');
        const colLat = acharColuna(focos.colunas, n => n === 'latitude' || n === 'lat', 'focos', 'latitude');
        const colLon = acharColuna(focos.colunas, n => ['longitude', 'lon', 'long'].includes(n), 'focos', 'longitude');
        let geojson = null;
        let poligonos = null;
        if (geojsonTexto) {
            try {
                geojson = JSON.parse(geojsonTexto);
            } catch (e) {
                throw new Error('O arquivo de limite municipal não é um GeoJSON válido.');
            }
            poligonos = poligonosDoGeojson(geojson);
        }

        const pontos = [];
        const focosPorDia = new Map();
        focos.linhas.forEach(linha => {
            const data = lerData(linha[colDataFoco], 'focos');
            const latitude = lerNumero(linha[colLat]);
            const longitude = lerNumero(linha[colLon]);
            if (poligonos && !dentroDaZona(longitude, latitude, poligonos)) return;
            focosPorDia.set(data, (focosPorDia.get(data) || 0) + 1);
            pontos.push({ latitude, longitude });
        });

        // 3. Fusão das séries (outer join por data); dia sem medição de PM2.5 fica nulo
        const datas = [...new Set([...somaPm.keys(), ...focosPorDia.keys()])].sort();
        const serie = datas.map(data => {
            const acc = somaPm.get(data);
            return {
                data,
                pm25: acc && acc.n > 0 ? acc.soma / acc.n : null,
                focos: focosPorDia.get(data) || 0
            };
        });

        // 4. Média móvel de 3 linhas dos focos (min_periods=1)
        serie.forEach((d, i) => {
            const janela = serie.slice(Math.max(0, i - 2), i + 1);
            d.focosMm3 = media(janela.map(j => j.focos));
        });

        const validos = serie.filter(d => d.pm25 !== null);
        if (validos.length === 0) throw new Error('Nenhuma medição de PM2.5 válida encontrada no CSV do SISAM.');

        const pmValidos = validos.map(d => d.pm25);
        const mmValidos = validos.map(d => d.focosMm3);
        const { r, p } = validos.length > 2 && variaNaSerie(pmValidos) && variaNaSerie(mmValidos)
            ? pearson(pmValidos, mmValidos)
            : { r: 0, p: 1 };

        const mediaPm25 = media(pmValidos);
        const maxPm25 = Math.max(...pmValidos);
        const totalFocos = serie.reduce((s, d) => s + d.focos, 0);
        const ec = (mediaPm25 / LIMITE_OMS) * Math.log1p(totalFocos);

        return {
            sucesso: true,
            kpis: {
                correlacao_r: arredondar(r, 3),
                p_valor: arredondar(p, 4),
                escore_criticidade: arredondar(ec, 2),
                status: classificar(ec),
                media_pm25: arredondar(mediaPm25, 2),
                max_pm25: arredondar(maxPm25, 2),
                total_focos: totalFocos
            },
            serie_temporal: {
                datas,
                pm25: serie.map(d => (d.pm25 === null ? null : arredondar(d.pm25, 2))),
                focos: serie.map(d => d.focos)
            },
            mapa: {
                geojson,
                pontos: pontos.slice(0, MAX_PONTOS_MAPA)
            }
        };
    }

    return { calcular };
});
