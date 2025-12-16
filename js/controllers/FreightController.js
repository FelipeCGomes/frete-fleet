import { FreightModel } from '../models/FreightModel.js';
import { FreightView } from '../views/FreightView.js';

class FreightController {
    constructor() {
        this.model = new FreightModel();
        this.view = new FreightView();
        this.todosPedidos = [];
        this.pedidosGeocodificados = [];
        this.resultadoCache = null;
        this.init();
    }

    init() {
        const saved = this.model.loadSettings();
        if (saved) {
            this.view.preencherConfig(saved.config, saved.frota);
            this.model.frotaDefault = saved.frota;
        } else {
            this.view.renderizarTabelaFrota(this.model.frotaDefault);
        }

        const btnSave = document.getElementById('btnSaveConfig');
        if (btnSave) btnSave.addEventListener('click', () => {
            const config = {
                config: this.view.obterConfigGlobal(),
                frota: this.view.obterConfigFrota(this.model.frotaDefault)
            };
            this.model.saveSettings(config);
            this.view.showToast("Configurações salvas!");
        });

        const btnReset = document.getElementById('btnResetConfig');
        if (btnReset) btnReset.addEventListener('click', () => {
            if (confirm("Restaurar padrão?")) { localStorage.removeItem('freteCalc_config'); location.reload(); }
        });

        const inpOrigem = document.getElementById('origemInput');
        if (inpOrigem) {
            this.view.configurarAutocomplete(inpOrigem, 'list-origem', async (val) => {
                const coord = await this.model.buscarCoordenadas(val);
                if (coord) return { ...coord, display_name: val };
                return null;
            });
        }

        const btnGps = document.getElementById('btnGPS');
        if (btnGps) btnGps.addEventListener('click', () => {
            if (!navigator.geolocation) return alert("Sem GPS");
            navigator.geolocation.getCurrentPosition(async (pos) => {
                const addr = await this.model.obterEnderecoPorCoordenada(pos.coords.latitude, pos.coords.longitude);
                if (addr && inpOrigem) inpOrigem.value = addr.display_name;
            });
        });

        const inpExcel = document.getElementById('excelInput');
        if (inpExcel) inpExcel.addEventListener('change', (e) => {
            if (e.target.files.length) {
                this.view.setLoading(true, "Lendo Planilha...");
                this.view.limparPreview();
                this.pedidosGeocodificados = [];

                setTimeout(async () => {
                    const json = await this.model.lerExcel(e.target.files[0]);
                    this.todosPedidos = this.model.processarPlanilha(json);
                    this.view.renderizarTabelaDados(this.todosPedidos);

                    this.view.setLoading(true, "Mapeando Clientes...");
                    this.pedidosGeocodificados = await this.model.geocodificarLote(this.todosPedidos, (pct) => {
                        this.view.atualizarProgresso(pct);
                    });

                    this.pedidosGeocodificados.forEach(p => this.view.adicionarPontoPreview(p));
                    this.view.focarMapaNosPontos();
                    this.view.setLoading(false);
                }, 100);
            }
        });

        const btnCalc = document.getElementById('btnCalcular');
        if (btnCalc) btnCalc.addEventListener('click', () => this.processar());

        document.addEventListener('click', async (e) => {

            // REMOVER PEDIDO
            const btnRemove = e.target.closest('.btn-remove-order');
            if (btnRemove) {
                e.stopPropagation();
                if (!confirm("Mover para Pendentes?")) return;
                const tIdx = parseInt(btnRemove.dataset.trip);
                const pIdx = parseInt(btnRemove.dataset.ped);
                const removido = this.resultadoCache.viagens[tIdx].destinos.splice(pIdx, 1)[0];
                this.resultadoCache.viagens[tIdx].pesoTotal -= removido.peso;
                this.resultadoCache.viagens[tIdx].ocupacaoPct = (this.resultadoCache.viagens[tIdx].pesoTotal / this.resultadoCache.viagens[tIdx].veiculo.capKg) * 100;
                this.resultadoCache.backlog.push(removido);
                this.recalcularRota(tIdx);
                return;
            }

            // ADICIONAR MANUAL
            const btnAdd = e.target.closest('.btn-manual-add');
            if (btnAdd) {
                const pedIdx = parseInt(btnAdd.dataset.pedIdx);
                const inputRoute = document.getElementById(`manualRoute_${pedIdx}`);
                const rotaAlvo = parseInt(inputRoute.value) - 1;
                if (isNaN(rotaAlvo) || rotaAlvo < 0 || rotaAlvo >= this.resultadoCache.viagens.length) return alert("Rota inválida!");
                const pedido = this.resultadoCache.backlog.splice(pedIdx, 1)[0];
                this.resultadoCache.viagens[rotaAlvo].destinos.push(pedido);
                this.resultadoCache.viagens[rotaAlvo].pesoTotal += pedido.peso;
                this.resultadoCache.viagens[rotaAlvo].ocupacaoPct = (this.resultadoCache.viagens[rotaAlvo].pesoTotal / this.resultadoCache.viagens[rotaAlvo].veiculo.capKg) * 100;
                this.recalcularRota(rotaAlvo);
                this.view.showToast(`Adicionado à Rota #${rotaAlvo + 1}`);
                return;
            }

            const btnMap = e.target.closest('.btn-maps');
            if (btnMap) { e.stopPropagation(); const idx = parseInt(btnMap.dataset.idx); const viagem = this.resultadoCache.viagens[idx]; const link = this.view.gerarLinkMaps(viagem); window.open(link, '_blank'); return; }

            const btnPrint = e.target.closest('.btn-print');
            if (btnPrint) { e.stopPropagation(); const idx = parseInt(btnPrint.dataset.idx); const viagem = this.resultadoCache.viagens[idx]; this.view.imprimirManifesto(viagem, idx); return; }

            const card = e.target.closest('.trip-card');
            if (card) {
                const idx = parseInt(card.dataset.idx);
                const details = card.querySelector('.trip-details');
                const icon = card.querySelector('.expand-icon');
                if (details) {
                    const isHidden = window.getComputedStyle(details).display === 'none';
                    details.style.display = isHidden ? 'block' : 'none';
                    if (icon) icon.style.transform = isHidden ? 'rotate(180deg)' : 'rotate(0deg)';
                    if (isHidden) card.classList.add('expanded'); else card.classList.remove('expanded');
                }
                this.selecionarViagem(idx, card);
            }
        });
    }

    async recalcularRota(tripIdx) {
        this.view.setLoading(true, "Recalculando...");
        const configGlobal = this.view.obterConfigGlobal();
        if (this.resultadoCache.viagens[tripIdx].destinos.length === 0) {
            this.resultadoCache.viagens.splice(tripIdx, 1);
        } else {
            this.resultadoCache.viagens[tripIdx].rota = await this.model.roteirizarViagem(this.resultadoCache.viagens[tripIdx], configGlobal);
        }
        this.view.renderizarResultados(this.resultadoCache);
        this.view.setLoading(false);
    }

    async processar() {
        try {
            const origemTxt = document.getElementById('origemInput').value;
            if (!origemTxt) return alert("Defina a Origem.");

            const filtrados = this.view.obterDadosFiltrados(this.todosPedidos);
            if (!filtrados || filtrados.length === 0) return alert("Nenhum pedido filtrado.");

            let destinos = [];
            if (this.pedidosGeocodificados.length > 0) {
                const ids = new Set(filtrados.map(p => p.id));
                destinos = this.pedidosGeocodificados.filter(p => ids.has(p.id));
            } else {
                this.view.setLoading(true, "Geocodificando...");
                destinos = await this.model.geocodificarLote(filtrados, (pct) => this.view.atualizarProgresso(pct));
            }

            this.view.setLoading(true, "Otimizando");
            const confFrota = this.view.obterConfigFrota(this.model.frotaDefault);
            const confGlobal = this.view.obterConfigGlobal();
            const origem = await this.model.buscarCoordenadas(origemTxt);

            const res = this.model.gerarViagensInteligentes(origem, destinos, confFrota, confGlobal);

            for (let i = 0; i < res.viagens.length; i++) {
                this.view.setLoading(true, `Roteirizando ${i + 1}/${res.viagens.length}`);
                res.viagens[i].rota = await this.model.roteirizarViagem(res.viagens[i], confGlobal);
            }

            this.resultadoCache = res;
            this.view.renderizarResultados(res);
            if (res.viagens.length > 0) this.selecionarViagem(0);

        } catch (e) {
            console.error(e);
            alert("Erro: " + e.message);
        } finally {
            this.view.setLoading(false);
        }
    }

    selecionarViagem(idx, card) {
        if (!this.resultadoCache || idx >= this.resultadoCache.viagens.length) return;
        document.querySelectorAll('.trip-card').forEach(c => c.classList.remove('active'));
        if (card) card.classList.add('active');
        this.view.desenharRota(this.resultadoCache.viagens[idx]);
    }
}

new FreightController();