// MOTOR PCI NO SERVIDOR (30/11/2026). Port fiel da decisão que hoje só existe no navegador (bmax-motor/index.html: matchPCI, revendasDentro, revendaPrincipal) + as regras do
// "Prompt-base do Agente de Qualificação" (Documentação/Prompt_Agente_Qualificacao_Leads_BMax_PCI.md, seções 5 a 9). Aqui só há DECISÃO, sem rede e sem escrita: dado o mesmo
// conjunto de fatos, o PCI é sempre o mesmo. Na dúvida (fato que falta) NÃO se decide: devolve estado "duvida" com a lista do que falta; quem avisa e quem escreve é outra camada.

const RAIO_KM_PADRAO = 50;          // comercial_bmax_config.raio_km
const PROXIMIDADE_KM = 3;           // ≤3 km vence qualquer classe (Política, decisão do André de 06/11/2026)
const NF_CORTE_PADRAO = 25000;      // comercial_bmax_config.nf_threshold
const RANK_CLASSE = { Diamante: 3, Ouro: 2, Prata: 1 };

function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371, d2r = Math.PI / 180;
    const dL = (lat2 - lat1) * d2r, dN = (lng2 - lng1) * d2r;
    const a = Math.sin(dL / 2) ** 2 + Math.cos(lat1 * d2r) * Math.cos(lat2 * d2r) * Math.sin(dN / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const semAcento = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Revendas BMax ativas, com coordenadas e classe do programa, dentro do raio, na ordem do Motor: ≤3 km primeiro (a mais próxima); depois Diamante > Ouro > Prata; empate: a mais próxima.
function revendasNoRaio(coords, revendas, raio = RAIO_KM_PADRAO) {
    if (!coords || coords.lat == null || coords.lng == null) return [];
    return revendas
        .filter(r => r.ativo && r.lat != null && r.lng != null && RANK_CLASSE[r.classe])
        .map(r => ({ ...r, km: haversineKm(coords.lat, coords.lng, Number(r.lat), Number(r.lng)) }))
        .filter(r => r.km <= raio)
        .sort((a, b) => {
            const aProx = a.km <= PROXIMIDADE_KM, bProx = b.km <= PROXIMIDADE_KM;
            if (aProx && !bProx) return -1;
            if (!aProx && bProx) return 1;
            if (aProx && bProx) return a.km - b.km;
            const ra = RANK_CLASSE[a.classe] || 0, rb = RANK_CLASSE[b.classe] || 0;
            if (ra !== rb) return rb - ra;
            return a.km - b.km;
        });
}

// PRODUTO (robô, laser ou máquina) a partir de TODAS as pistas do card, da mais forte para a mais fraca (regra do André, 30/11/2026: a página/campanha de origem diz muito do produto):
//  1) modelo citado (LQ, RM/B500, Hardmig, AluTIG...)  2) campanha/fonte/origem (ex.: "Meta – anúncio Solda a Laser")  3) segmento do card  4) texto livre (aplicação, histórico da conversa, oportunidade, notas)
//  5) título (dica fraca). Segmento genérico "Máquinas" NÃO vence uma pista específica de laser/robô na campanha. Devolve { produto, fonte, confianca: "alta"|"media"|"fraca", alertas[] }.
const RE_LASER = /\blaser\b|\blq\s*-?\d{3,4}/;
const RE_ROBO = /\brobo\b|\brobos\b|\brobot\w*|\bcobot\b|\brm\s*-?\d{3,4}|\bb50\d\w*|\bposicionador\w*/;
const RE_MAQ_MODELO = /\b(hardmig|alutig|alumig|tigon|duramax|hardcut|q25|m500\w*)\s*-?\s*\d*/;
const RE_MAQ_TEXTO = /maquina de solda|maquina de soldar|maquina para solda|maquina para soldar|soldadora|solda tig|solda mig|solda mag|\btig\b|\bmig\b|eletrodo|multiprocesso|multi-processo|inversora|plasma|corte plasma|equipamento de solda|equipamento para solda|\bsoldar\b|soldagem/;
function produtoDoCard(c) {
    const txt = x => semAcento(x || "");
    const modelo = txt([c.maquina, c.recomendado, c.produtos].filter(Boolean).join(" "));
    const origemTxt = txt([c.campanha, c.fonte, c.origem].filter(Boolean).join(" "));
    const livre = txt([c.aplicacao, c.historico, c.oportunidade, c.notas, c.interesse].filter(Boolean).join(" "));
    const seg = txt(c.segmento), titulo = txt(c.titulo);
    const alertas = [];
    const pista = (re, s) => re.test(s);
    const resp = (produto, fonte, confianca) => ({ produto, fonte, confianca, alertas, ...(confianca === "fraca" ? { fraca: true } : {}) });
    // 1) modelo citado
    if (pista(RE_LASER, modelo)) return resp("laser", "modelo/máquina de interesse", "alta");
    if (pista(RE_ROBO, modelo)) return resp("robo", "modelo/máquina de interesse", "alta");
    if (pista(RE_MAQ_MODELO, modelo)) return resp("maquina", "modelo/máquina de interesse", "alta");
    // pista de modelo no texto livre ("indicada a ALUTIG 350", "Hardmig 550")
    const modeloNoTexto = livre.match(RE_MAQ_MODELO);
    // 2) campanha / fonte / origem
    if (pista(RE_LASER, origemTxt)) { if (seg.includes("maquina") && !seg.includes("laser")) alertas.push("a campanha é de laser e o segmento do card diz Máquinas: valeu a campanha"); return resp("laser", "campanha/fonte do lead", "media"); }
    if (pista(RE_ROBO, origemTxt)) return resp("robo", "campanha/fonte do lead", "media");
    if (pista(RE_MAQ_MODELO, origemTxt)) return resp("maquina", "campanha/fonte do lead", "media");
    // 3) segmento do card
    if (seg.includes("laser")) return resp("laser", "segmento do card", "alta");
    if (seg.includes("rob")) return resp("robo", "segmento do card", "alta");
    if (seg.includes("maquina")) return resp("maquina", "segmento do card", "alta");
    // 4) texto livre
    if (modeloNoTexto) return resp("maquina", "modelo citado na aplicação/conversa", "media");
    // texto que cita o MODELO de laser/robô (LQ 1250, RM/B500) E diz a palavra laser/robô: duas pistas concordando, é certeza (caso Edvaldo, 03/12/2026)
    if (/\blq\s*-?\d{3,4}/.test(livre) && /\blaser\b/.test(livre)) return resp("laser", "modelo e palavra 'laser' citados na aplicação/conversa", "alta");
    if (/\b(rm\s*-?\d{3,4}|b50\d\w*)/.test(livre) && /\brobo\w*|\bcobot\b/.test(livre)) return resp("robo", "modelo e palavra 'robô' citados na aplicação/conversa", "alta");
    if (pista(RE_LASER, livre)) return resp("laser", "texto da aplicação/conversa", "fraca");
    if (pista(RE_ROBO, livre)) return resp("robo", "texto da aplicação/conversa", "fraca");
    if (pista(RE_MAQ_TEXTO, livre)) return resp("maquina", "texto da aplicação/conversa", "fraca");
    // lead que quer COMPRAR e descreve uma aplicação de solda (material, espessura, uso): é máquina, sem sinal de laser ou robô
    if (/compra/.test(txt(c.interesse)) && /solda|solder|aco|inox|aluminio|chapa|tubo|espessura|serralheria|carbono/.test(livre)) return resp("maquina", "interesse de compra + aplicação de solda (sem sinal de laser/robô)", "fraca");
    // 5) título
    if (/\blaser\b/.test(titulo)) return resp("laser", "título (dica fraca)", "fraca");
    if (/\brobo\b/.test(titulo)) return resp("robo", "título (dica fraca)", "fraca");
    return { produto: null, fonte: null, confianca: null, alertas };
}

// PREÇO FINAL "c/ desconto" da página de preços BMax (tabela 2, "Automação"): pv_sp x multiplicador de ICMS do estado ÷ (1 − total de impostos/100) x multiplicador da
// (origem, classe, categoria). Regra do André (30/11/2026) para estimar o valor: sempre CLASSE 6 e origem REVENDA, mesmo que o lead tenha chegado pela Boxer. Sem multiplicador cadastrado, vale o pv_sp.
// estado = { mult_4_icms, mult_total } da UF; mult = multiplicador de (segmento, classe 6, categoria_grupo).
function precoFinalClasse6(pvSp, estado, mult) {
    const base = Number(pvSp);
    if (!(base > 0)) return null;
    const e = estado || { mult_4_icms: 1, mult_total: 1.5 };   // SP, o estado de referência da tabela
    const t = base * Number(e.mult_4_icms) / (1 - Number(e.mult_total) / 100);
    return mult != null && Number.isFinite(Number(mult)) ? t * Number(mult) : t;
}

// QUANTIDADE de máquinas citada no texto ("2 máquinas", "duas soldas", "03 equipamentos"); 1 se não disser.
const NUM_EXTENSO = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
function quantidadeDe(texto) {
    const t = semAcento(texto);
    const m = t.match(/\b(\d{1,3}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\s*(maquinas?|equipamentos?|unidades?|soldadoras?|inversoras?|fontes?|maq\b|un\b)/);
    if (!m) return { qtd: 1, explicita: false };
    const n = NUM_EXTENSO[m[1]] || Number(m[1]);
    return n >= 1 && n <= 200 ? { qtd: n, explicita: true } : { qtd: 1, explicita: false };
}

// VALOR estimado quando a faixa/valor do card não existe (regra do André, 30/11/2026): 1) modelo citado x quantidade pela TABELA DE PREÇOS BMax (pv_sp);
// 2) sem modelo: 2 máquinas ou mais = acima de R$ 25 mil; 1 máquina = até R$ 25 mil. Devolve { valor, fonte, confianca } ou null.
const FAMILIAS_PRECO = ["hardmig", "alutig", "alumig", "tigon", "duramax", "hardcut", "q25", "m500"];
function estimarValor({ texto, precos = [], nfCorte = NF_CORTE_PADRAO }) {
    const t = semAcento(texto);
    const { qtd, explicita } = quantidadeDe(texto);
    const citados = [...t.matchAll(/\b(hardmig|alutig|alumig|tigon|duramax|hardcut|q25|m500)\s*-?\s*(\d{2,4})?/g)].map(m => ({ familia: m[1], num: m[2] ? Number(m[2]) : null }));
    // a mesma família citada com e sem número (ex.: "AluTIG 350" e depois só "alutig") é UMA máquina: vale a menção com número
    const comNumero = new Set(citados.filter(c => c.num).map(c => c.familia));
    const unicos = [...new Map(citados.filter(c => c.num || !comNumero.has(c.familia)).map(c => [c.familia + (c.num || ""), c])).values()];
    const precoDe = c => {
        const lista = precos.filter(p => { const nome = semAcento(p.modelo).replace(/\s+/g, ""); return nome.startsWith(c.familia) && Number(p.pv_sp) > 0; })
            .map(p => ({ ...p, n: Number((semAcento(p.modelo).match(/\d{2,4}/) || [0])[0]) }));
        if (!lista.length) return null;
        return (c.num ? lista.sort((a, b) => Math.abs(a.n - c.num) - Math.abs(b.n - c.num))[0] : lista.sort((a, b) => Number(b.pv_sp) - Number(a.pv_sp))[0]);
    };
    const achados = unicos.map(c => ({ c, p: precoDe(c) })).filter(x => x.p);
    if (achados.length) {
        const soma = achados.length > 1 ? achados.reduce((s, x) => s + Number(x.p.pv_sp), 0) : Number(achados[0].p.pv_sp) * qtd;
        const nomes = achados.map(x => x.p.modelo.split(" ")[0]).join(" + ");
        return { valor: soma, fonte: `tabela de preços: ${nomes}${achados.length === 1 && qtd > 1 ? " x " + qtd : ""}`, confianca: "media" };
    }
    if (explicita && qtd >= 2) return { valor: nfCorte + 0.01, fonte: `${qtd} máquinas citadas (2 ou mais = acima de R$ ${nfCorte.toLocaleString("pt-BR")})`, confianca: "fraca" };
    return { valor: nfCorte, fonte: "1 máquina (sem modelo nem quantidade no texto: considerado até R$ " + nfCorte.toLocaleString("pt-BR") + ")", confianca: "fraca" };
}

// "55.000,00" ou "55000" -> 55000; vazio/lixo -> null
function lerValor(txt) {
    const t = String(txt == null ? "" : txt).replace(/[^\d,.-]/g, "");
    if (!t) return null;
    const n = /,\d{1,2}$/.test(t) ? Number(t.replace(/\./g, "").replace(",", ".")) : Number(t.replace(/,/g, ""));
    return Number.isFinite(n) && n > 0 ? n : null;
}

// Campo "Faixa de valor" do formulário (criado em 30/11/2026): "Até R$ 25 mil" / "Acima de R$ 25 mil" / "Não se aplica (robô ou laser)". Devolve o valor-limite equivalente ou null.
function valorDaFaixa(txt, nfCorte = NF_CORTE_PADRAO) {
    const t = semAcento(txt);
    if (t.startsWith("ate")) return nfCorte;               // ≤ corte
    if (t.startsWith("acima")) return nfCorte + 0.01;      // > corte
    return null;
}

// RESPONSÁVEL do card (regra do projeto, confirmada em 30/11/2026):
//  - PCI 12 (a revenda ainda vai decidir 12A/12B) e 12A: André Coelho. No 12B, por escolha ou depois de 48 h úteis, o Portal devolve o card ao Vendedor Técnico do município;
//  - PCI 1 a 11 (Boxer conduz): Vendedor Técnico do MUNICÍPIO (planilha "Base IBGE_Area Vendedores Boxer": Carlos, Lucas Ferreira ou Max);
//  - lead de origem revenda (13 a 16): o Portal define; o agente não mexe.
// area = { vendedorTecnico, tecnicoAplicacao, comercial } do município (src/data/ibge_area_vendedores_2026-11-30.json).
const RESPONSAVEL_PCI12 = "André Coelho";
function responsavelDoCard({ codigo, area }) {
    if (codigo == null) return { nome: null, motivo: "sem PCI definido" };
    if (codigo === 12) return { nome: RESPONSAVEL_PCI12, motivo: "PCI 12: o André acompanha até a revenda decidir (12B devolve ao vendedor do município)" };
    if (!area || !area.vendedorTecnico) return { nome: null, motivo: "município sem Vendedor Técnico na planilha" };
    return { nome: area.vendedorTecnico, motivo: "Vendedor Técnico do município (planilha de áreas)" };
}

// Núcleo: PCI a partir dos fatos. fatos: { produto, origem: "boxer"|"revenda", valor (número|null), revProx (bool|null), repAtivo (bool|null), condutor }
// Devolve { estado: "definido"|"duvida"|"nao_se_aplica", pci: "PCI 6"|null, codigo, pendenteDecisaoRevenda48h, faltando: [...], modelo }
function decidirPci(fatos, { nfCorte = NF_CORTE_PADRAO } = {}) {
    const f = fatos || {};
    const faltando = [];
    if (!f.produto) faltando.push("produto (robô, laser ou máquina)");
    // Lead de revenda/representante pelo Portal: o PCI (13 a 16) já é definido pelo Portal conforme o condutor; o agente não o decide.
    if (f.origem === "revenda") return { estado: "nao_se_aplica", pci: null, codigo: null, motivo: "lead de origem revenda: o Portal define o PCI (13 a 16) conforme quem conduz", faltando };
    if (f.origem !== "boxer") faltando.push("origem do lead");
    if (f.produto === "maquina" && f.valor == null) faltando.push(`valor estimado (corte de R$ ${nfCorte.toLocaleString("pt-BR")})`);
    if (f.revProx == null) faltando.push("localização do lead (CEP/coordenadas) para saber se há revenda no raio");
    if (f.repAtivo == null) faltando.push("representante da região");
    if (faltando.length) return { estado: "duvida", pci: null, codigo: null, faltando };

    const { produto, revProx, repAtivo } = f;
    let codigo, modelo = "BOX>IND", pendente = false;
    if (produto === "robo") codigo = !revProx ? (repAtivo ? 2 : 1) : 3;
    else if (produto === "laser") codigo = !revProx ? (repAtivo ? 5 : 4) : 6;
    else {
        const acima = f.valor > nfCorte;
        if (acima) codigo = !revProx ? (repAtivo ? 8 : 7) : 9;
        else codigo = !revProx ? (repAtivo ? 11 : 10) : 12;
    }
    if ([6, 9].includes(codigo)) modelo = "BOX+REV>IND";
    if (codigo === 12) { modelo = "BOX>REV ou BOX+REV>IND"; pendente = true; }   // a revenda decide 12A/12B em 48 h úteis; o Portal cuida disso
    return { estado: "definido", pci: `PCI ${codigo}`, codigo, modelo, pendenteDecisaoRevenda48h: pendente, faltando: [] };
}

// Classificação completa de um lead: junta fatos do card + contexto geográfico já resolvido.
// card: { produto{}, valor, origem } ; geo: { coords, ibge, cidade, uf, cep, ddd, repBmax } ; revendas: lista de revendas (comercial_revendas_bmax)
// Valor do campo "Segmento de produto" do Pipefy para cada produto (opções do campo: Máquinas, Laser, Robo, Não se aplica)
const SEGMENTO_DO_PRODUTO = { maquina: "Máquinas", laser: "Laser", robo: "Robo" };

function classificar({ produto, valor, origem, geo, revendas, cfg = {} }) {
    const raio = cfg.raio || RAIO_KM_PADRAO, nfCorte = cfg.nfCorte || NF_CORTE_PADRAO;
    const temCoords = !!(geo && geo.coords && geo.coords.lat != null);
    const noRaio = temCoords ? revendasNoRaio(geo.coords, revendas, raio) : [];
    const repDaRevenda = noRaio[0] && noRaio[0].rep ? String(noRaio[0].rep).trim() : null;   // regra do André (30/11/2026): município sem representante na cobertura usa o da revenda escolhida
    const repNome = (geo && geo.repBmax) || repDaRevenda || null;
    const repAtivo = geo && (geo.ibge || geo.repBmax !== undefined) ? !!repNome : null;
    const base = decidirPci({ produto: produto && produto.produto, origem, valor, revProx: temCoords ? noRaio.length > 0 : null, repAtivo, condutor: null }, { nfCorte });
    const principal = noRaio[0] || null;
    const alertas = [];
    if (principal && !geo.repBmax) alertas.push(repDaRevenda ? `município sem representante na cobertura: usado o representante da revenda (${repDaRevenda})` : "revenda no raio, mas município sem representante na cobertura e a revenda não tem representante cadastrado");
    if (produto && produto.fraca) alertas.push("produto deduzido só do título/campanha (dica fraca)");
    if (base.estado === "definido" && base.codigo === 12) alertas.push("PCI 12: a revenda decide 12A/12B em 48 h úteis; classe de preço 6 no primeiro preço");
    return {
        ...base,
        revenda: principal ? { nome: principal.nome_rd || principal.nome, classe: principal.classe, km: Number(principal.km.toFixed(1)) } : null,
        revendasNoRaio: noRaio.map(r => ({ nome: r.nome_rd || r.nome, classe: r.classe, km: Number(r.km.toFixed(1)) })),
        representante: repNome,
        segmentoSugerido: produto && produto.produto ? SEGMENTO_DO_PRODUTO[produto.produto] : null,
        classePrecoSugerida: base.estado === "definido" && base.codigo === 12 ? 6 : null,
        apoioDiamante: produto && produto.produto === "laser" ? (noRaio.find(r => r.classe === "Diamante") ? { nome: (noRaio.find(r => r.classe === "Diamante").nome_rd || noRaio.find(r => r.classe === "Diamante").nome) } : null) : null,
        alertas,
    };
}

// CEP digitado no campo NUMÉRICO do card (qualquer formato): "01310-100", "1310100" (o campo numérico come o zero à esquerda), "1310100.0", "01 310 100"...
// Devolve { cep: "01310100"|null, status: "vazio"|"ok"|"corrigido"|"invalido", motivo }. Não consulta nada na internet (a existência do CEP é checada em motorPciDados).
function normalizarCep(bruto) {
    if (bruto == null || String(bruto).trim() === "") return { cep: null, status: "vazio" };
    let s = String(bruto).trim();
    if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, "");                       // 1310100.0 -> 1310100
    if (/^\d+\.\d*[1-9]\d*$/.test(s) && !/^\d{1,3}(\.\d{3})+$/.test(s)) return { cep: null, status: "invalido", motivo: `CEP "${bruto}" tem casa decimal` };
    const d = s.replace(/\D/g, "");
    if (!d || /^(\d)\1+$/.test(d)) return { cep: null, status: "invalido", motivo: `CEP "${bruto}" inválido` };
    if (d.length === 8) return { cep: d, status: "ok" };
    if (d.length === 7) return { cep: "0" + d, status: "corrigido", motivo: "faltava o zero à esquerda (campo numérico)" };
    return { cep: null, status: "invalido", motivo: `CEP "${bruto}" não tem 8 dígitos` };
}

module.exports = { normalizarCep, precoFinalClasse6, haversineKm, revendasNoRaio, produtoDoCard, quantidadeDe, estimarValor, lerValor, valorDaFaixa, responsavelDoCard, RESPONSAVEL_PCI12, decidirPci, classificar, RAIO_KM_PADRAO, PROXIMIDADE_KM, NF_CORTE_PADRAO };
