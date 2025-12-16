export class FreightModel {
    constructor() {
        this.tabelaANTT = {
            2: { tipo: "VUC/Toco", CC: 360.45, CCD: 3.85 },
            3: { tipo: "Truck", CC: 450.12, CCD: 5.21 },
            4: { tipo: "Bi-Truck", CC: 545.78, CCD: 6.15 },
            5: { tipo: "Carreta", CC: 630.90, CCD: 7.02 },
            6: { tipo: "Carreta LS", CC: 725.15, CCD: 8.10 },
            7: { tipo: "Bitrem", CC: 755.40, CCD: 8.95 },
            9: { tipo: "Rodotrem", CC: 810.20, CCD: 10.25 }
        };

        this.frotaDefault = [
            { id: "Van", tipo: "Van", capKg: 1800, qtd: 2, maxStops: 30, consumo: 9.0, eixos: 2, custoFixo: 100 },
            { id: "3/4", tipo: "3/4 (VUC)", capKg: 5000, qtd: 3, maxStops: 25, consumo: 7.0, eixos: 2, custoFixo: 150 },
            { id: "Toco", tipo: "Toco", capKg: 8000, qtd: 3, maxStops: 20, consumo: 5.5, eixos: 2, custoFixo: 200 },
            { id: "Truck", tipo: "Truck", capKg: 14000, qtd: 5, maxStops: 15, consumo: 4.0, eixos: 3, custoFixo: 300 },
            { id: "Bi-truck", tipo: "Bi-Truck", capKg: 18000, qtd: 4, maxStops: 12, consumo: 3.5, eixos: 4, custoFixo: 350 },
            { id: "Carreta", tipo: "Carreta", capKg: 32000, qtd: 2, maxStops: 5, consumo: 2.5, eixos: 5, custoFixo: 450 },
            { id: "Rodotrem", tipo: "Rodotrem", capKg: 50000, qtd: 1, maxStops: 2, consumo: 1.8, eixos: 9, custoFixo: 700 }
        ];
    }

    saveSettings(data) { localStorage.setItem('freteCalc_config', JSON.stringify(data)); }
    loadSettings() { const s = localStorage.getItem('freteCalc_config'); return s ? JSON.parse(s) : null; }

    lerExcel(arquivo) {
        return new Promise((res, rej) => {
            const r = new FileReader();
            r.onload = e => {
                try {
                    const wb = XLSX.read(e.target.result, { type: 'array' });
                    const sh = wb.Sheets[wb.SheetNames[0]];
                    res(XLSX.utils.sheet_to_json(sh, { raw: false }));
                } catch (err) { rej(err); }
            };
            r.readAsArrayBuffer(arquivo);
        });
    }

    processarPlanilha(json) {
        return json.map((row, idx) => {
            const cleanNum = (v) => parseFloat(String(v || 0).replace('R$', '').replace(/\./g, '').replace(',', '.').trim()) || 0;
            const cleanStr = (s) => String(s || '').trim().toUpperCase();

            // --- CORREÇÃO DEFINITIVA DE PESO ---
            // Assume que a planilha está SEMPRE em Toneladas
            let peso = cleanNum(row['Peso'] || row['peso']);
            let pesoKg = peso * 1000;

            // Volume (Estimativa se não tiver)
            let volume = cleanNum(row['Volume'] || row['volume'] || row['m3']);
            if (volume === 0 && pesoKg > 0) volume = pesoKg / 250;

            const ag = cleanStr(row['Agendamento'] || row['agendamento']);
            const temAg = ag.includes('SIM') || ag.includes('S');

            return {
                id: idx,
                pedido: row['Pedido'] || `PED-${idx + 1}`,
                cliente: row['Cliente'] || row['Nome Cliente'] || 'Diversos',
                cidade: cleanStr(row['Cidade'] || row['cidade']),
                uf: cleanStr(row['UF'] || row['uf']),
                bairro: cleanStr(row['Bairro'] || row['bairro']),
                endereco: `${cleanStr(row['Bairro'] || '')}, ${cleanStr(row['Cidade'] || '')} - ${cleanStr(row['UF'] || '')}, Brasil`.replace(/^, /, ''),
                peso: pesoKg, // Kg Corrigido
                volume: volume,
                valor: cleanNum(row['Valor'] || row['valor']),
                agendado: temAg,
                dataAgenda: row['Data Agendamento'] || '',
                horaAgenda: row['Hora Agendamento'] || '',
                status: cleanStr(row['Status'] || 'Roteirizar'),
                lat: null, lon: null
            };
        }).filter(p => p.cidade && !p.status.includes('CANCELADO'));
    }

    async obterEnderecoPorCoordenada(lat, lon) { try { const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`); const d = await r.json(); return { display_name: d.display_name, lat, lon }; } catch { return null; } }
    async geocodificarLote(lista, cb) { const res = []; const delay = ms => new Promise(r => setTimeout(r, ms)); for (let i = 0; i < lista.length; i++) { const c = await this.buscarCoordenadas(lista[i].endereco); if (c) res.push({ ...lista[i], ...c }); if (cb) cb(Math.round(((i + 1) / lista.length) * 100)); await delay(500); } return res; }
    async buscarCoordenadas(end) { try { const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(end)}&limit=1&countrycodes=br`); const d = await r.json(); if (!d.length) return null; return { lat: parseFloat(d[0].lat), lon: parseFloat(d[0].lon) }; } catch { return null; } }
    distanciaKm(lat1, lon1, lat2, lon2) { const R = 6371; const dLat = (lat2 - lat1) * Math.PI / 180; const dLon = (lon2 - lon1) * Math.PI / 180; const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2); return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)); }

    gerarViagensInteligentes(origem, destinos, configFrota, configGlobal) {
        let frota = JSON.parse(JSON.stringify(configFrota));

        let pedidos = destinos.map(d => {
            d.distOrigem = this.distanciaKm(origem.lat, origem.lon, d.lat, d.lon);
            d.visitado = false;
            d.scorePrioridade = d.agendado ? 100 : 0;
            return d;
        });

        pedidos.sort((a, b) => (b.scorePrioridade - a.scorePrioridade) || (b.distOrigem - a.distOrigem));

        const viagens = [];
        const backlog = [];
        const raio = configGlobal.radiusKm || 150;

        while (true) {
            const pivo = pedidos.find(p => !p.visitado);
            if (!pivo) break;

            let cluster = pedidos.filter(p => !p.visitado && this.distanciaKm(pivo.lat, pivo.lon, p.lat, p.lon) <= raio);
            cluster.sort((a, b) => b.peso - a.peso);

            while (cluster.length > 0) {
                let melhorViagem = null;
                let melhorScore = Infinity;
                let melhorVeiculoIdx = -1;
                let melhorIndices = [];

                // Lógica de Priorização (Switch do usuário)
                const pesoCluster = cluster.reduce((acc, p) => acc + p.peso, 0);
                let frotaIteracao = [...frota];

                if (configGlobal.prioritizeSmall && pesoCluster <= 8500) {
                    frotaIteracao.sort((a, b) => a.capKg - b.capKg); // Menor -> Maior
                } else {
                    frotaIteracao.sort((a, b) => b.capKg - a.capKg); // Maior -> Menor (Padrão)
                }

                for (let vIdx = 0; vIdx < frotaIteracao.length; vIdx++) {
                    const veiculo = frotaIteracao[vIdx];
                    if (veiculo.qtd <= 0) continue;

                    let carga = [], pesoTotal = 0, indices = [];
                    const limiteParadas = veiculo.capKg > 25000 ? veiculo.maxStops : Math.floor(veiculo.maxStops * 1.5);

                    for (let i = 0; i < cluster.length; i++) {
                        const p = cluster[i];
                        if ((pesoTotal + p.peso <= veiculo.capKg) && (carga.length < limiteParadas)) {
                            carga.push(p);
                            pesoTotal += p.peso;
                            indices.push(i);
                        }
                    }

                    if (carga.length > 0) {
                        const ocupacao = pesoTotal / veiculo.capKg;
                        let aceitavel = true;
                        // Regra de Eficiência
                        if (veiculo.capKg > 40000 && ocupacao < 0.70) aceitavel = false;
                        if (veiculo.capKg > 25000 && ocupacao < 0.60) aceitavel = false;
                        if (cluster.length < 5) aceitavel = true;

                        // Se estiver priorizando pequenos e o veiculo for pequeno, bonus no score
                        let bonus = 1;
                        if (configGlobal.prioritizeSmall && veiculo.capKg <= 8500) bonus = 0.5;

                        const score = ((1 / (ocupacao + 0.01)) * (veiculo.custoFixo || 100)) * bonus;

                        if (aceitavel && score < melhorScore) {
                            melhorScore = score;
                            // Encontra indice na frota original
                            melhorVeiculoIdx = frota.findIndex(v => v.id === veiculo.id);
                            melhorIndices = indices;
                            melhorViagem = {
                                id: Math.random().toString(36).substr(2, 6),
                                veiculo: { ...veiculo },
                                pesoTotal, destinos: carga, origem, rota: null,
                                score: score, ocupacaoPct: ocupacao * 100
                            };
                        }
                    }
                }

                if (melhorViagem) {
                    melhorViagem.destinos.forEach(d => d.visitado = true);
                    viagens.push(melhorViagem);
                    melhorIndices.sort((a, b) => b - a);
                    for (let idx of melhorIndices) cluster.splice(idx, 1);
                    frota[melhorVeiculoIdx].qtd--;
                } else {
                    const fail = cluster.shift();
                    fail.visitado = true;
                    backlog.push(fail);
                }
            }
        }
        return { viagens, backlog };
    }

    async roteirizarViagem(viagem, configGlobal) {
        const coordsIda = [viagem.origem, ...viagem.destinos];
        const urlIda = `https://router.project-osrm.org/trip/v1/driving/${coordsIda.map(p => `${p.lon},${p.lat}`).join(';')}?source=first&roundtrip=false&overview=full&geometries=geojson`;

        try {
            const resIda = await fetch(urlIda);
            const dataIda = await resIda.json();
            if (dataIda.code !== 'Ok') throw new Error();
            const tripIda = dataIda.trips[0];

            let tripVolta = { distance: 0, duration: 0, geometry: null };
            if (configGlobal.roundtrip) {
                const coordsGeo = tripIda.geometry.coordinates;
                const lastCoord = coordsGeo[coordsGeo.length - 1];
                const urlVolta = `https://router.project-osrm.org/route/v1/driving/${lastCoord[0]},${lastCoord[1]};${viagem.origem.lon},${viagem.origem.lat}?overview=full&geometries=geojson`;
                const resVolta = await fetch(urlVolta);
                const dataVolta = await resVolta.json();
                if (dataVolta.routes) tripVolta = dataVolta.routes[0];
            }

            const distKm = (tripIda.distance + tripVolta.distance) / 1000;
            const consumo = viagem.veiculo.consumo || 4.0;
            const custoDiesel = (distKm / consumo) * configGlobal.dieselPrice;
            const custoFixo = viagem.veiculo.custoFixo || 0;
            const pedagiosQtd = Math.floor(distKm / 100);
            const custoPedagio = pedagiosQtd * (viagem.veiculo.eixos || 2) * 9.0;
            const custoTotalReal = custoDiesel + custoPedagio + custoFixo; // SEM MOTORISTA

            const tempoDescargaMin = (viagem.pesoTotal / 1000) * configGlobal.unloadTime;
            const tempoTotalSec = tripIda.duration + tripVolta.duration + (tempoDescargaMin * 60);
            const h = Math.floor(tempoTotalSec / 3600);
            const m = Math.round((tempoTotalSec % 3600) / 60);
            const tempoFormatado = `${h}h ${m}m`;

            return {
                geometryIda: tripIda.geometry, geometryVolta: tripVolta.geometry,
                distKm, custoTotal: custoTotalReal,
                custoDiesel, custoPedagio,
                tempoFormatado, pedagiosQtd
            };
        } catch (e) {
            return { geometryIda: null, geometryVolta: null, distKm: 0, custoTotal: 0 };
        }
    }
}