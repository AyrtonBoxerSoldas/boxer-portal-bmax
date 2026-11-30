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

// Produto a partir do segmento do card e/ou do texto da máquina. Devolve { produto: "robo"|"laser"|"maquina"|null, fonte }.
function produtoDoCard({ segmento, maquina, titulo, campanha, recomendado }) {
    const seg = semAcento(segmento);
    if (seg.includes("laser")) return { produto: "laser", fonte: "segmento do card" };
    if (seg.includes("rob")) return { produto: "robo", fonte: "segmento do card" };
    const texto = semAcento([maquina, recomendado].filter(Boolean).join(" ")).replace(/[^a-z0-9]+/g, "");
    if (texto) {
        if (/laser|lq\d/.test(texto)) return { produto: "laser", fonte: "máquina de interesse" };
        if (/robo|robot|rm\d|b500|posicionador|troly|cabecote/.test(texto)) return { produto: "robo", fonte: "máquina de interesse" };
        if (/hardmig|hard\d|duramax|dura\d|tigon|alutig|alumig|alu\d|m500|hardcut|q25|multiprocesso|plasma|inversora/.test(texto)) return { produto: "maquina", fonte: "máquina de interesse" };
    }
    if (seg.includes("maquina")) return { produto: "maquina", fonte: "segmento do card" };
    const dica = semAcento([titulo, campanha].filter(Boolean).join(" "));
    if (/\blaser\b/.test(dica)) return { produto: "laser", fonte: "título/campanha (dica fraca)", fraca: true };
    if (/\brobo\b/.test(dica)) return { produto: "robo", fonte: "título/campanha (dica fraca)", fraca: true };
    return { produto: null, fonte: null };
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
// area = { vendedorTecnico, tecnicoAplicacao, comercial } do município (src/data/ibge_area_vendedores_2026-11-17.json).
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
function classificar({ produto, valor, origem, geo, revendas, cfg = {} }) {
    const raio = cfg.raio || RAIO_KM_PADRAO, nfCorte = cfg.nfCorte || NF_CORTE_PADRAO;
    const temCoords = !!(geo && geo.coords && geo.coords.lat != null);
    const noRaio = temCoords ? revendasNoRaio(geo.coords, revendas, raio) : [];
    const repAtivo = geo && (geo.ibge || geo.repBmax !== undefined) ? !!geo.repBmax : null;
    const base = decidirPci({ produto: produto && produto.produto, origem, valor, revProx: temCoords ? noRaio.length > 0 : null, repAtivo, condutor: null }, { nfCorte });
    const principal = noRaio[0] || null;
    const alertas = [];
    if (principal && !geo.repBmax) alertas.push("revenda no raio, mas município sem representante na cobertura (lacuna de cadastro)");
    if (produto && produto.fraca) alertas.push("produto deduzido só do título/campanha (dica fraca)");
    if (base.estado === "definido" && base.codigo === 12) alertas.push("PCI 12: a revenda decide 12A/12B em 48 h úteis; classe de preço 6 no primeiro preço");
    return {
        ...base,
        revenda: principal ? { nome: principal.nome_rd || principal.nome, classe: principal.classe, km: Number(principal.km.toFixed(1)) } : null,
        revendasNoRaio: noRaio.map(r => ({ nome: r.nome_rd || r.nome, classe: r.classe, km: Number(r.km.toFixed(1)) })),
        representante: geo && geo.repBmax ? geo.repBmax : null,
        classePrecoSugerida: base.estado === "definido" && base.codigo === 12 ? 6 : null,
        apoioDiamante: produto && produto.produto === "laser" ? (noRaio.find(r => r.classe === "Diamante") ? { nome: (noRaio.find(r => r.classe === "Diamante").nome_rd || noRaio.find(r => r.classe === "Diamante").nome) } : null) : null,
        alertas,
    };
}

module.exports = { haversineKm, revendasNoRaio, produtoDoCard, lerValor, valorDaFaixa, responsavelDoCard, RESPONSAVEL_PCI12, decidirPci, classificar, RAIO_KM_PADRAO, PROXIMIDADE_KM, NF_CORTE_PADRAO };
