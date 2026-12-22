// CORREÇÕES AUTOMÁTICAS DO AUDITOR (André, 03/12/2026). O auditor corrige sozinho o que tem CERTEZA e deixa comentário no card; só vira alerta
// (e-mail para o André) o que ele tem dúvida ou não consegue resolver. Regras:
//  1. ETIQUETAS: só ACRESCENTA ("RD: Indústria") e só REMOVE a que ELE MESMO inseriu (tabela bmax_auditoria_correcoes). Nunca troca nem tira
//     etiqueta que já estava no card. "Qualificado" (SDR-IA) é Indústria. Só em card ABERTO (card vendido com a etiqueta nova entraria na comissão).
//  2. RESPONSÁVEL: o Pipefy tem dois campos (cabeçalho do card e o campo ativo "Responsável" do formulário; o outro, arquivado, é ignorado).
//     Antes de preencher, valida o PCI com o Motor PCI (motorPciDados.analisarCard); corrige o PCI quando o motor tem confiança ALTA, e então grava
//     o responsável pelo PCI nos DOIS campos. PCI 12/12A = André (regra firme); PCI 1 a 11 e 12B = Vendedor Técnico do município (planilha de áreas);
//     PCI 13 a 16 e X: o Portal define, o auditor só iguala os dois campos quando um deles está vazio.
// Modo (AUDITOR_CORRECOES): "simulacao" (padrão: só devolve o que FARIA, não grava nada) ou "ligado". ?dry=1 do cron sempre simula.

const { QueryTypes } = require("sequelize");
const { logger } = require("../logger");
const A = require("./auditorCards.service");
const Catalogo = require("./catalogoProdutos.service");
const Pistas = require("./pistasCard.service");

const PIPE_ID = "307242360";
const PIPE_NOME = "CRM BOXER SOLDAS";
const FASES_ABERTAS = new Set(["Lead", "Em contato", "Negociação", "Demonstração"]);
const ETIQUETA_INDUSTRIA = { id: "318205346", name: "RD: Indústria" };
const OUTROS_FUNIS = ["RD: SDR", "RD: Revenda", "RD: BMAX"];
const ORIGEM_SDR_IA = ["Qualificado", "Via IA (WhatsApp)"];
// Lead que quer ser REVENDEDOR (formulário "Interesse = Revenda", ex.: loja física): etiqueta RD: Revenda e responsável Cristina, a vendedora desse tipo de cliente
const ETIQUETA_REVENDA = { id: null, name: "RD: Revenda" };     // o id é resolvido pelo nome no pipe
const LIMITE_POR_RODADA = 40;
const EMAIL_ANDRE = "andre.coelho@boxersoldas.com.br";
const EMAIL_CRISTINA = "vendas.3@boxersoldas.com.br";

const modoAtual = (env = process.env) => {
    const u = String(env.AGENTE_MODO || "").trim().toLowerCase();   // AGENTE_MODO (agente único, 15/12/2026): gravar = ligado; desligado/simulacao = simulação. Sem ele (ou inválido) vale AUDITOR_CORRECOES.
    if (u === "gravar") return "ligado";
    if (u === "simulacao" || u === "desligado") return "simulacao";
    return String(env.AUDITOR_CORRECOES || "simulacao").trim().toLowerCase() === "ligado" ? "ligado" : "simulacao";
};
const semAcento = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

// ─── Leitura do card cru do Pipefy ────────────────────────────────────────────────────────────────────────

function campoDoCard(card, id) { const f = (card.fields || []).find(x => x.field && x.field.id === id); return f && f.value != null ? String(f.value) : ""; }
// valor do campo "Responsável" do formulário: lista JSON de NOMES de membros (ex.: ["Carlos Alberto Fernandes "]) ou "[]"
function nomesDoCampoResponsavel(valor) {
    try { const a = JSON.parse(valor || "[]"); return (Array.isArray(a) ? a : [a]).map(x => String(x || "").trim()).filter(Boolean); }
    catch (e) { return String(valor || "").trim() ? [String(valor).trim()] : []; }
}
// membros do pipe: { porNomeOuEmail: Map(minúsculo -> {id,email,name}) }
function indexarMembros(membros) {
    const m = new Map();
    for (const u of membros || []) { const reg = { id: String(u.id), email: String(u.email).toLowerCase(), name: String(u.name || "").trim() }; m.set(reg.name.toLowerCase(), reg); m.set(reg.email, reg); }
    return m;
}
function estadoDoCard(card, membros) {
    const header = (card.assignees || []).map(a => String(a.email || "").toLowerCase()).filter(Boolean);
    const form = nomesDoCampoResponsavel(campoDoCard(card, "respons_vel")).map(n => { const r = membros.get(n.toLowerCase()); return r ? r.email : "?" + n; });
    return {
        id: String(card.id), titulo: card.title || "", fase: card.current_phase && card.current_phase.name, etiquetas: require("./etiquetasEfetivas").etiquetasEfetivasDoCard(card),
        pci: campoDoCard(card, "perfil_pci"), header, form,
        interesse: campoDoCard(card, "interesse_compra_ou_revenda").trim(), segmento: campoDoCard(card, "segmento_de_produto").trim(), estado: campoDoCard(card, "estado").trim(),
        cep: campoDoCard(card, "cep").trim(), cidade: campoDoCard(card, "cidade").trim(),
    };
}

// ─── Regras puras (testadas sem banco nem Pipefy) ─────────────────────────────────────────────────────────

// ETIQUETAS. Devolve { acao: "nada"|"adicionar"|"duvida", etiqueta, motivo }.
function planejarEtiqueta(c) {
    if (!FASES_ABERTAS.has(c.fase)) return { acao: "nada" };                       // vendido/perdido: não mexe (entraria na comissão)
    const et = c.etiquetas || [];
    if (et.includes(ETIQUETA_INDUSTRIA.name)) return { acao: "nada" };
    if (et.some(e => OUTROS_FUNIS.includes(e))) return { acao: "nada" };            // já tem funil definido (SDR, Revenda, BMAX): não é da Indústria
    if (c.interesse === "Revenda") return { acao: "adicionar", etiqueta: ETIQUETA_REVENDA, motivo: 'o lead quer ser revendedor (formulário "Interesse = Revenda"): é do funil Revenda, não da Indústria' };
    if (et.some(e => ORIGEM_SDR_IA.includes(e))) return { acao: "adicionar", etiqueta: ETIQUETA_INDUSTRIA, motivo: 'lead do SDR-IA ("Qualificado"/"Via IA") é da Indústria e ficava fora do Portal' };
    const k = A.pciKey(c.pci);
    const pciIndustria = /^PCI([1-9]|1[0-2])[AB]?$/.test(k);
    // PCI da Indústria (1 a 12B) e nenhuma etiqueta de funil: o PCI manda, o card é da Indústria (etiquetas de campanha ou "12A – Revenda atende" não são funil)
    if (pciIndustria) return { acao: "adicionar", etiqueta: ETIQUETA_INDUSTRIA, motivo: `${c.pci} é PCI de lead da Indústria e o card não tinha etiqueta de funil` };
    if (!et.length && !k) return { acao: "duvida", motivo: "card sem etiqueta e sem PCI: não dá para saber se é da Indústria" };
    if (!et.length) return { acao: "duvida", motivo: `card sem etiqueta com ${c.pci}: não dá para saber se é da Indústria` };
    return { acao: "nada" };                                                        // etiquetas de campanha etc.: o auditor não decide
}

// Remover só o que o próprio auditor inseriu, quando o card passou a ter outro funil (BMAX, SDR ou Revenda)
function deveRemoverEtiquetaInserida(c, inseriuIndustria) {
    return !!inseriuIndustria && (c.etiquetas || []).includes(ETIQUETA_INDUSTRIA.name) && (c.etiquetas || []).some(e => OUTROS_FUNIS.includes(e));
}

// PCI: só corrige com confiança ALTA do motor, lead da Boxer, PCI do card vazio ou 1 a 11. Nunca mexe em 12/12A/12B, 13 a 16 e X (decisão da revenda ou do Portal).
// Exceção (André, 03/12/2026: "mais certo definir do que não definir"): com confiança MÉDIA o auditor também corrige quando o PCI atual é de OUTRO produto
// que o Motor enxerga (ex.: PCI de robô num lead de laser sem nenhum sinal de robô): o PCI atual já está comprovadamente errado.
function planejarPci({ pciCard, analise }) {
    const r = analise && analise.resultado;
    if (analise && analise.catalogo && (analise.catalogo.tipo === "acessorio" || analise.catalogo.tipo === "consumivel")) return null;   // item é acessório/consumível pelo nome (tabela de preços): nunca PCI de máquina
    const k0 = A.pciKey(pciCard);
    const prodMotor = analise && analise.produto && ({ maquina: "maquinas" }[analise.produto.produto] || analise.produto.produto);
    const pciDeOutroProduto = !!(k0 && A.PRODUTO_POR_PCI[k0] && prodMotor && A.PRODUTO_POR_PCI[k0] !== prodMotor);
    const confOk = !!r && (r.confianca === "alta" || (r.confianca === "media" && pciDeOutroProduto));
    if (!r || r.estado !== "definido" || !confOk || !analise.origem || analise.origem.origem !== "boxer") return null;
    if (!(r.codigo >= 1 && r.codigo <= 11)) return null;
    const k = A.pciKey(pciCard);
    if (k === `PCI${r.codigo}`) return null;
    if (k && !/^PCI([1-9]|1[01])$/.test(k)) return null;
    return { de: pciCard || null, para: `PCI ${r.codigo}`, codigo: r.codigo };
}

// Lê os comentários do card e devolve o responsável que o Portal escreveu na criação ("[Tarefa · task · prazo ... · responsável Revenda]"). "não informado" não conta.
function responsavelDosComentarios(comentarios) {
    for (const c of [...(comentarios || [])].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) {
        const m = /responsável\s+([^\]·]+?)\s*\]/i.exec(String(c.text || ""));
        if (m && !/n[ãa]o informado/i.test(m[1])) return m[1].trim();
    }
    return null;
}

// Caminho que o Portal escreveu no comentário do card: "Boxer vende ..." (BOX+REV>IND) ou "Revenda vende" (BOX>REV). null se não achar.
function caminhoDosComentarios(comentarios) {
    for (const c of [...(comentarios || [])].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) {
        const m = /Caminho:\s*(Boxer vende|Revenda vende)/i.exec(String(c.text || ""));
        if (m) return /^boxer/i.test(m[1]) ? "BOX+REV>IND" : "BOX>REV";
    }
    return null;
}

// RESPONSÁVEL. header/form: e-mails (form pode ter "?nome" quando o nome não é de nenhum membro). esperado: { email, nome, firme, motivo } ou null.
// Devolve { acao: "nada"|"definir"|"copiar"|"duvida", para (e-mail), motivo }.
function planejarResponsavel({ header, form, esperado }) {
    const iguais = header.length === 1 && form.length === 1 && header[0] === form[0];
    if (esperado) {
        if (iguais && header[0] === esperado.email) return { acao: "nada" };
        if (iguais && !esperado.firme) return { acao: "nada" };   // os dois campos concordam numa pessoa: troca deliberada (ex.: vendedor que já está em contato). Só a regra firme (PCI 12/12A, 13-16, revenda nova) sobrescreve.
        return { acao: "definir", para: esperado.email, motivo: esperado.motivo };
    }
    if (iguais) return { acao: "nada" };
    if (header.length === 1 && !form.length) return { acao: "copiar", para: header[0], motivo: "campo Responsável do formulário vazio: copiei o do cabeçalho" };
    if (form.length === 1 && !form[0].startsWith("?") && !header.length) return { acao: "copiar", para: form[0], motivo: "cabeçalho do card sem responsável: copiei o do formulário" };
    if (!header.length && !form.length) return { acao: "duvida", motivo: "sem responsável nos dois campos e o PCI não define quem deve ser" };
    return { acao: "duvida", motivo: `os dois campos de responsável divergem (cabeçalho: ${header.join(", ") || "vazio"}; formulário: ${form.join(", ") || "vazio"}) e o PCI não define quem deve ser` };
}

// ─── Execução ─────────────────────────────────────────────────────────────────────────────────────────────

async function garantirTabela(sequelize) {
    await sequelize.query(`CREATE TABLE IF NOT EXISTS bmax_auditoria_correcoes (
        id BIGSERIAL PRIMARY KEY, card_id TEXT NOT NULL, tipo TEXT NOT NULL, campo TEXT, antes TEXT, depois TEXT, motivo TEXT,
        criado_em TIMESTAMPTZ NOT NULL DEFAULT now(), desfeito_em TIMESTAMPTZ)`, { type: QueryTypes.RAW });
    await sequelize.query(`CREATE INDEX IF NOT EXISTS bmax_auditoria_correcoes_card ON bmax_auditoria_correcoes (card_id)`, { type: QueryTypes.RAW });
}

async function idDaEtiqueta(d, nome) {
    const lista = (await d.pipefyFetch(`query($id: ID!) { pipe(id: $id) { labels { id name } } }`, { id: PIPE_ID })).pipe.labels || [];
    const l = lista.find(x => semAcento(x.name) === semAcento(nome));
    if (!l) throw new Error(`etiqueta "${nome}" não existe no pipe`);
    return String(l.id);
}
// Segmento e Estado de um card de revenda que nasceu incompleto: vêm do Motor (produto pelo texto da máquina; UF pelo CNPJ/CEP), só quando o motor está seguro
function planejarCampos({ c, analise, opcoes, cepInfo = null, soCep = false, cepTexto = null }) {
    const out = [];
    const r = (analise && analise.resultado) || {};
    // CEP: o campo é obrigatório. Se estiver vazio, vem do que a pessoa digitou no campo Cidade ("CEP 18730-000"), do que está escrito nas notas/comentários
    // do card (cepTexto) ou, na falta, do cadastro do CNPJ (certeza: é o endereço oficial)
    if (!c.cep) {
        let m = /\bcep\D{0,3}(\d{5})\D?(\d{3})\b/i.exec(c.cidade || "");
        let origemCep = "estava digitado no campo Cidade", daCidade = true;
        if (!m && /^\d{8}$/.test(String(cepTexto || ""))) { m = [null, cepTexto.slice(0, 5), cepTexto.slice(5)]; origemCep = "estava escrito nas notas/comentários do card"; daCidade = false; }
        const geoCnpj = analise && analise.geo && /^\d{8}$/.test(String(analise.geo.cep || "")) && analise.geo.fonteCnpj ? analise.geo : null;
        const titulo = t => String(t).toLowerCase().replace(/(^|\s)(\S)/g, (x, a, b) => a + b.toUpperCase());
        // o CEP digitado vale se a consulta o conhece OU se bate na região (4 primeiros dígitos) do CEP do cadastro do CNPJ (CEP "geral" de município pequeno não aparece nas bases)
        const digitadoOk = m && (cepInfo || (geoCnpj && geoCnpj.cep.slice(0, 4) === m[1].slice(0, 4)));
        if (digitadoOk) {
            out.push({ campo: "cep", rotulo: "CEP", de: null, para: m[1] + m[2], origem: origemCep });
            const cid = (cepInfo && cepInfo.cidade) || (geoCnpj && geoCnpj.cidade && titulo(geoCnpj.cidade));
            if (cid && (daCidade || !c.cidade)) out.push({ campo: "cidade", rotulo: "Cidade", de: c.cidade, para: cid, origem: daCidade ? "o campo tinha o CEP em vez da cidade" : "cidade do CEP" });
        } else if (analise && analise.geo && /^\d{8}$/.test(String(analise.geo.cep || "")) && analise.geo.fonteCnpj) {
            out.push({ campo: "cep", rotulo: "CEP", de: null, para: String(analise.geo.cep), origem: "CEP do cadastro do CNPJ na Receita" });
            if (/^\s*cep\b/i.test(c.cidade || "") && analise.geo.cidade) out.push({ campo: "cidade", rotulo: "Cidade", de: c.cidade, para: String(analise.geo.cidade).toLowerCase().replace(/(^|\s)(\S)/g, (x, a, b) => a + b.toUpperCase()), origem: "o campo tinha um CEP inválido em vez da cidade; cidade do cadastro do CNPJ" });
        }
    }
    // Estado e Cidade vazios (CEP já preenchido ou recém-achado): vêm do CEP/CNPJ (André, 17/12/2026). Sem Estado a conta da classe de preço assumia SP.
    const geoEstadoCidade = () => {
        const g = (analise && analise.geo) || {}; const sai = [];
        if (!c.estado && g.uf) { const o = (opcoes.estado || []).find(x => x.endsWith(`(${g.uf})`)); if (o) sai.push({ campo: "estado", rotulo: "Estado", de: null, para: o, origem: "UF do CEP/CNPJ" }); }
        if (!c.cidade && g.cidade && !out.some(x => x.campo === "cidade")) { const cid = String(g.cidade); sai.push({ campo: "cidade", rotulo: "Cidade", de: null, para: cid === cid.toUpperCase() ? cid.toLowerCase().replace(/(^|\s)(\S)/g, (x, a2, b2) => a2 + b2.toUpperCase()) : cid, origem: "cidade do CEP/CNPJ" }); }
        return sai;
    };
    if (soCep) { for (const x of geoEstadoCidade()) out.push(x); return out; }
    if (!c.segmento && r.segmentoSugerido && analise.produto && !analise.produto.fraca && analise.produto.confianca === "alta") {   // Segmento só com CERTEZA (confiança alta do Motor)
        const o = (opcoes.segmento || []).find(x => semAcento(x) === semAcento(r.segmentoSugerido));
        if (o) out.push({ campo: "segmento_de_produto", rotulo: "Segmento de produto", de: null, para: o });
    }
    const uf = analise && analise.geo && analise.geo.uf;
    if (!c.estado && uf) {
        const o = (opcoes.estado || []).find(x => x.endsWith(`(${uf})`));
        if (o) out.push({ campo: "estado", rotulo: "Estado", de: null, para: o });
    }
    for (const x of geoEstadoCidade()) if (x.campo === "cidade") out.push(x);
    return out;
}

// CNPJ pelo texto do card (18/12/2026): só em card de funil que o agente trabalha. Cristina e "RD: Revenda" fora de Lead/Em contato nunca; CNPJ já com 14 dígitos nunca é trocado.
function cnpjPodeSerPorTexto(c, cnpjDoCampo) {
    if (String(cnpjDoCampo || "").replace(/\D/g, "").length === 14) return false;
    if ([...(c.header || []), ...(c.form || [])].some(e => String(e).toLowerCase() === EMAIL_CRISTINA)) return false;
    if ((c.etiquetas || []).includes("RD: Revenda") && !["Lead", "Em contato"].includes(c.fase)) return false;
    return true;
}
function planejarCnpjPorTexto(pistas) {
    const l = (pistas && pistas.cnpjs) || [];
    if (l.length === 1) return { acao: "gravar", cnpj: l[0] };
    if (l.length > 1) return { acao: "duvida", motivo: `há ${l.length} CNPJs válidos nas notas/comentários (${l.join(", ")}); defina qual é o do cliente` };
    return null;
}

function emailDoResponsavel(nome) { return require("./motorPciRunner.service").emailDoResponsavel(nome); }

// Análise do Motor PCI para o card (lê CNPJ/CEP; não grava nada). Mesmo preparo do Agente PCI: papel da negociação e blindagem.
// Comentários do card (cache por rodada). Falha de leitura não derruba a análise.
async function comentariosDe(id, d) {
    d._comCache = d._comCache || new Map();
    if (!d._comCache.has(id)) { try { d._comCache.set(id, (await d.comentarios(id)) || []); } catch (e) { d._comCache.set(id, []); } }
    return d._comCache.get(id);
}
// Cópia do card com o texto dos comentários somado às Notas: assim o Motor lê tudo o que a equipe escreveu (máquina, local, quantidade...).
async function cardComComentarios(cardRaw, d) {
    const txt = Pistas.textoDosComentarios(await comentariosDe(String(cardRaw.id), d));
    if (!txt) return cardRaw;
    const campos = (cardRaw.fields || []).filter(f => !(f.field && f.field.id === "notas"));
    const notas = campoDoCard(cardRaw, "notas");
    return { ...cardRaw, fields: [...campos, { name: "Notas", value: [notas, txt].filter(Boolean).join("\n"), field: { id: "notas" } }] };
}

async function analisar(cardRaw, d) {
    cardRaw = await cardComComentarios(cardRaw, d);
    const ctx = await d.contextoMotor();
    const cnpj = String(campoDoCard(cardRaw, "cnpj")).replace(/\D/g, "");
    const neg = d.papeis.get(cnpj) || {};
    const nasceu = !!(neg.em && Math.abs(new Date(cardRaw.created_at) - new Date(neg.em)) <= 3 * 86400000);
    const blindagem = await d.blindagem(cnpj, cardRaw.id).catch(() => null);
    const analise = await d.motor.analisarCard(cardRaw, ctx, { negociacaoPapel: nasceu ? neg.papel || null : null, negociacaoRevenda: nasceu ? neg.revenda || null : null, blindagem });
    try { if (analise) analise.catalogo = await Catalogo.classificarMaquina(campoDoCard(cardRaw, "m_quina_de_interesse")); } catch (e) { /* sem catálogo: segue só com o Motor */ }
    return analise;
}
async function analisarSeguro(cardRaw, d) { try { return await analisar(cardRaw, d); } catch (e) { return null; } }

// O que o motor diz para o card: { pciPlano, esperado, erro }
async function validarComMotor(cardRaw, estado, d) {
    const k = A.pciKey(estado.pci);
    // PCI 12 e 12A: regra firme do projeto (André), sem depender de geografia
    if (k === "PCI12" || k === "PCI12A") return { pciPlano: null, esperado: { email: EMAIL_ANDRE, nome: "André Coelho", firme: true, motivo: `${estado.pci}: o André acompanha (regra do projeto)` } };
    if (k === "PCIX") return { pciPlano: null, esperado: null };
    // PCI 13 a 16 (lead da revenda pelo Portal): o Portal já escreveu quem é o responsável no primeiro comentário do card ("[Tarefa ... responsável Revenda]"; "Revenda" = André)
    if (/^PCI1[3-6]$/.test(k)) {
        const coment = await d.comentarios(estado.id);
        let nome = responsavelDosComentarios(coment);
        // Revenda atende, mas a BOXER vende (BOX+REV>IND): o responsável é o Vendedor Técnico do município (regra de 03/12/2026), não o André
        if (nome && /^revenda$/i.test(nome) && caminhoDosComentarios(coment) === "BOX+REV>IND") {
            const analise = await analisarSeguro(cardRaw, d);
            const area = analise && analise.geo && analise.geo.ibge ? d.motor.areaDoMunicipio(analise.geo.ibge) : null;
            const vend = area && area.vendedorTecnico;
            if (vend && emailDoResponsavel(vend)) return { pciPlano: null, esperado: { email: emailDoResponsavel(vend), nome: vend, firme: true, motivo: `${estado.pci}: a Boxer vende (BOX+REV>IND), então o responsável é o Vendedor Técnico do município` } };
            return { pciPlano: null, esperado: null, motivoSemEsperado: "a Boxer vende, mas não achei o Vendedor Técnico do município do lead" };
        }
        const email = nome ? (/^revenda$/i.test(nome) ? EMAIL_ANDRE : emailDoResponsavel(nome)) : null;
        return email ? { pciPlano: null, esperado: { email, nome: /^revenda$/i.test(nome) ? "André Coelho" : nome, firme: true, motivo: `${estado.pci}: responsável definido pelo Portal na criação do card (comentário: "responsável ${nome}")` } } : { pciPlano: null, esperado: null, motivoSemEsperado: "o comentário do Portal não traz o responsável" };
    }
    try {
        const analise = await analisar(cardRaw, d);
        const pciPlano = planejarPci({ pciCard: estado.pci, analise });
        const codigoFinal = pciPlano ? pciPlano.codigo : (/^PCI([1-9]|1[01])$/.test(k) ? Number(k.slice(3)) : k === "PCI12B" ? 12 : null);
        if (codigoFinal == null) return { pciPlano, esperado: null };
        // 12B e 1 a 11 -> Vendedor Técnico do município (o motor só calcula o responsável quando ELE definiu o PCI; aqui usa o PCI final do card)
        const area = analise.geo && analise.geo.ibge ? d.motor.areaDoMunicipio(analise.geo.ibge) : null;
        const resp = codigoFinal === 12 ? { nome: area && area.vendedorTecnico } : require("./motorPci.service").responsavelDoCard({ codigo: codigoFinal, area });
        const email = resp && resp.nome ? emailDoResponsavel(resp.nome) : null;
        if (!email) return { pciPlano, esperado: null, motivoSemEsperado: analise.geo && analise.geo.ibge ? "município sem Vendedor Técnico mapeado" : "não consegui localizar o município do lead (CNPJ/CEP)" };
        return { pciPlano, esperado: { email, nome: resp.nome, firme: false, motivo: `PCI ${codigoFinal}: Vendedor Técnico do município (planilha de áreas)` } };
    } catch (e) { return { pciPlano: null, esperado: null, erro: String(e.message || e).slice(0, 160) }; }
}

const ehFaseVendida = nome => /^(venda efetiva|entrega tecnica)$/.test(semAcento(nome));
// MARCO (André, 03/12/2026): só as vendas fechadas a partir de hoje são conferidas/corrigidas. O legado migrado do RD não é tocado nem gera alerta.
const MARCO_VENDIDOS = new Date("2026-12-03T00:00:00-03:00");
// JANELA DO PORTAL (André, 05/12/2026): o auditor enxerga os mesmos cards que o Portal. Entra card CRIADO desde 01/05/2026 ("Data de criação (RD)"; sem ela, a
// data do Pipefy) ou VENDIDO com fechamento desde 01/09/2026 (card antigo, ciclo longo). Venda fechada a partir do MARCO é corrigida com certeza; venda
// anterior ao MARCO só é conferida e PROPOSTA (mexer nela muda comissão já lançada: aprovação do André).
const JANELA_CRIACAO = "2026-05-01";
const JANELA_VENDAS_ANTIGAS = "2026-09-01";
const isoDoCampo = v => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(String(v || "")) || /(\d{4})-(\d{2})-(\d{2})/.exec(String(v || "")); return m ? (m[1].length === 4 ? `${m[1]}-${m[2]}-${m[3]}` : `${m[3]}-${m[2]}-${m[1]}`) : null; };
function dentroDaJanelaPortal(raw) {
    const criacao = isoDoCampo(campoDoCard(raw, "data_de_cria_o_rd")) || String(raw.created_at || "").slice(0, 10);
    if (criacao && criacao >= JANELA_CRIACAO) return true;
    const fechamento = isoDoCampo(campoDoCard(raw, "data_de_fechamento"));
    return !!fechamento && fechamento >= JANELA_VENDAS_ANTIGAS;
}
// RODADA FORÇADA (André, 18/12/2026): até 22/12/2026 00:00 as cotas por rodada sobem para zerar o acúmulo; depois voltam sozinhas ao normal (sem novo deploy)
const FORCADA_ATE = Date.parse("2026-12-22T00:00:00-03:00");
const forca = (normal, forcada) => (Date.now() < FORCADA_ATE ? forcada : normal);
const MAX_VENDIDOS_POR_RODADA = forca(15, 35);
// TIPO DE FUNIL (André, 15/12/2026): "Indústria" = etiqueta RD: Indústria (as demais, como Qualificado e Meta Ads, são apoio). Card só RD: Revenda ou RD: BMAX tem outro objetivo:
// o auditor só completa CEP, cidade, estado, CNPJ, interesse, etiqueta, responsável e representante; nunca PCI, segmento, revenda/loja, classe, valor, ZEN nem aviso do Agente PCI.
// Com duas etiquetas de funil o card é Indústria (e a etiqueta de funil extra é apagada). Sem etiqueta de funil ou só RD: SDR: regra de hoje (tratado como Indústria).
const FUNIS_RD = ["RD: Indústria", "RD: Revenda", "RD: BMAX", "RD: SDR"];
function tipoFunil(raw) {
    const e = require("./etiquetasEfetivas").etiquetasEfetivasDoCard(raw);
    if (e.includes("RD: Indústria")) return "industria";
    if (e.includes("RD: BMAX")) return "bmax";
    if (e.includes("RD: Revenda")) return "revenda";
    return "industria";
}
const ehNaoIndustria = raw => tipoFunil(raw) !== "industria";
const MAX_REP_BMAX_POR_RODADA = 20;
// RD: BMAX (André, 15/12/2026): o representante vem do campo "representante" da negociação do Portal; sem ele, o que o Motor PCI indica para a revenda. Só preenche vazio ou "Sem representante"; nunca troca um representante real.
async function verificarRepresentanteBmax(cards, d, { aplicar = false, registrar = async () => {}, feito = () => {}, duvida = () => {} } = {}) {
    const r = { candidatos: 0, corrigidos: 0 };
    const fila = cards.filter(raw => {
        const fase = raw.current_phase && raw.current_phase.name;
        if (!(FASES_ABERTAS.has(fase) || ehFaseVendida(fase)) || !dentroDaJanelaPortal(raw) || tipoFunil(raw) !== "bmax") return false;
        const rep = campoDoCard(raw, "representante");
        return !rep.trim() || /^sem\s*representante$/.test(semAcento(rep));
    });
    r.candidatos = fila.length;
    for (const raw of fila.slice(0, MAX_REP_BMAX_POR_RODADA)) {
        const c = { id: String(raw.id), titulo: raw.title || "" };
        const cnpj = String(campoDoCard(raw, "cnpj")).replace(/\D/g, "");
        const neg = d.papeis && d.papeis.get(cnpj);
        let nome = neg && String(neg.rep || "").trim() ? String(neg.rep).trim() : null, origem = "negociação do Portal";
        if (!nome) { const an = await analisarSeguro(raw, d); nome = (an && an.resultado && an.resultado.representante) || null; origem = "representante da revenda segundo o Motor PCI"; }
        if (!nome) { duvida(c, "representante_bmax", "card RD: BMAX sem representante: a negociação do Portal não tem e o Motor PCI não indicou nenhum"); continue; }
        const opc = require("./motorPciAgente.service").opcaoDoPipefy((await opcoesRevendaRep(d)).representante, nome);
        if (!opc) { duvida(c, "representante_bmax", `o representante "${nome}" (${origem}) não está nas opções do Pipefy`); continue; }
        if (aplicar) {
            const vivo = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: c.id })).card;
            const atual = vivo ? campoDoCard(vivo, "representante") : "";
            if (atual.trim() && !/^sem\s*representante$/.test(semAcento(atual))) continue;   // alguém já preencheu
            await d.updateCardField(c.id, "representante", opc);
            await registrar(c, "campo", "representante", atual, opc, `card RD: BMAX: ${origem}`);
            await d.createComment(c.id, `🤖 Auditor: Representante preenchido: ${opc} (${origem}).`);
            r.corrigidos++;
        }
        feito(c, `${aplicar ? "preencheu" : "preencheria"} o Representante do card RD: BMAX: ${opc} (${origem})`);
    }
    return r;
}
// Card com RD: Indústria e outra etiqueta de funil: é Indústria; apaga só a etiqueta de funil extra (as de apoio ficam).
async function limparFunilDuplo(cards, d, { aplicar = false, registrar = async () => {}, feito = () => {} } = {}) {
    const r = { candidatos: 0, corrigidos: 0 };
    for (const raw of cards) {
        const fase = raw.current_phase && raw.current_phase.name;
        if (!(FASES_ABERTAS.has(fase) || ehFaseVendida(fase)) || !dentroDaJanelaPortal(raw)) continue;
        const nomes = (raw.labels || []).map(l => l.name);
        const extras = nomes.filter(n => FUNIS_RD.includes(n) && n !== "RD: Indústria");
        if (!nomes.includes("RD: Indústria") || !extras.length) continue;
        r.candidatos++;
        const c = { id: String(raw.id), titulo: raw.title || "" };
        if (aplicar) {
            const mant = (raw.labels || []).filter(l => !extras.includes(l.name)).map(l => String(l.id));
            await d.pipefyFetch(`mutation($id: ID!, $l: [ID]) { updateCard(input: { id: $id, label_ids: $l }) { card { id } } }`, { id: c.id, l: mant });
            await registrar(c, "etiqueta_rm", "etiqueta", extras.join(", "), null, "card com duas etiquetas de funil: é Indústria");
            await d.createComment(c.id, `🤖 Auditor: o card tinha RD: Indústria e ${extras.join(", ")}; é tratado como Indústria, então tirei a etiqueta de funil extra. As demais ficaram.`);
            r.corrigidos++;
        }
        feito(c, `${aplicar ? "tirou" : "tiraria"} a etiqueta de funil extra (${extras.join(", ")}): o card é Indústria`);
    }
    return r;
}const MAX_CEP_POR_RODADA = 25;   // vendas antigas que só precisam do CEP (consulta barata ao CNPJ)

// Quando o card foi vendido: "Data de fechamento" (dd/mm/aaaa) ou, sem ela, a primeira vez que entrou na fase vendida (lido ao vivo do Pipefy).
async function dataDoVendido(raw, d) {
    const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(campoDoCard(raw, "data_de_fechamento"));
    if (m) return new Date(`${m[3]}-${m[2]}-${m[1]}T12:00:00-03:00`);
    try {
        const h = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { phases_history { phase { name } firstTimeIn } } }`, { id: String(raw.id) })).card.phases_history || [];
        const t = h.filter(x => ehFaseVendida(x.phase && x.phase.name) && x.firstTimeIn).map(x => new Date(x.firstTimeIn)).sort((a, b) => a - b)[0];
        return t || null;
    } catch (e) { return null; }
}

// Valor total quando o campo Produtos tem uma única linha "1x MODELO — R$ 56.500,00" (certeza); mais de uma linha ou quantidade diferente de 1 = não adivinha.
function valorDosProdutos(produtos) {
    const linhas = String(produtos || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (linhas.length !== 1) return null;
    const m = /^1\s*x\b.*R\$\s*([\d.]+,\d{2})\s*$/i.exec(linhas[0]);
    return m ? m[1] : null;
}

// Confere os cards vendidos. VENDA NOVA (desde o marco) incompleta: corrige o que tem certeza (PCI pelo Motor com confiança alta, CNPJ único achado nas
// notas/comentários, Valor total de produto único) e alerta o resto. Legado: só conta. opts: { aplicar, registrar(c,tipo,campo,antes,depois,motivo), feito(c,texto) }.
// COERÊNCIA DE REVENDA E REPRESENTANTE (André, 09/12/2026): "Sem revenda" e "Sem representante" são respostas válidas, mas têm que fazer sentido pelas regras do Motor PCI.
// Só julga lead da BOXER com o Motor DEFINIDO em confiança ALTA e produto que não é acessório/consumível. Devolve { plano: [{campo,rotulo,de,para,motivo}], avisos: [] }.
// plano = divergência certa ("Sem revenda" mas há revenda no raio; "Sem representante" mas a cobertura tem representante). avisos = diferença que só merece conferência.
function planejarRevendaRep({ revenda, representante, analise, opcoes = {} }) {
    const out = { plano: [], avisos: [] };
    const r = analise && analise.resultado;
    if (!r || r.estado !== "definido" || r.confianca !== "alta" || !analise.origem || analise.origem.origem !== "boxer") return out;
    if (analise.catalogo && (analise.catalogo.tipo === "acessorio" || analise.catalogo.tipo === "consumivel")) return out;
    const igual = (a, b) => semAcento(a).replace(/[^a-z0-9]/g, "") === semAcento(b).replace(/[^a-z0-9]/g, "");
    const semRev = /^sem\s*revenda$/.test(semAcento(revenda)), semRep = /^sem\s*representante$/.test(semAcento(representante));
    const Agente = require("./motorPciAgente.service");
    const noRaio = r.revendasNoRaio || [];
    if (semRev && r.revenda) {
        const opc = Agente.opcaoDoPipefy(opcoes.revenda, r.revenda.nome);
        if (opc) out.plano.push({ campo: "revenda_loja", rotulo: "Revenda/Loja", de: revenda, para: opc, motivo: `o Motor achou a revenda ${r.revenda.nome} a ${r.revenda.km} km (dentro do raio)` });
        else out.avisos.push(`"Sem revenda", mas há a revenda ${r.revenda.nome} a ${r.revenda.km} km e ela não está nas opções do Pipefy`);
    } else if (!semRev && String(revenda || "").trim()) {
        if (!noRaio.length) out.avisos.push(`revenda "${String(revenda).trim()}" no card, mas o Motor não achou nenhuma revenda no raio`);
        else if (!noRaio.some(x => igual(x.nome, revenda))) out.avisos.push(`revenda "${String(revenda).trim()}" não está entre as do raio (${noRaio.slice(0, 3).map(x => `${x.nome} ${x.km} km`).join("; ")})`);
    }
    if (semRep && r.representante) {
        const opc = Agente.opcaoDoPipefy(opcoes.representante, r.representante);
        if (opc) out.plano.push({ campo: "representante", rotulo: "Representante", de: representante, para: opc, motivo: `a cobertura do município tem o representante ${r.representante}` });
        else out.avisos.push(`"Sem representante", mas a cobertura indica ${r.representante} e ele não está nas opções do Pipefy`);
    } else if (!semRep && String(representante || "").trim() && r.representante && !igual(representante, r.representante)
        && !require("./influenciadores").mantemRepresentante(representante)) {   // influenciador ou representante/funcionário Boxer de fora do BMax é válido (André, 10/12/2026)
        const opcR = Agente.opcaoDoPipefy(opcoes.representante, r.representante);
        if (opcR) out.plano.push({ campo: "representante", rotulo: "Representante", de: String(representante).trim(), para: opcR, troca: true, motivo: `o representante do card difere do da cobertura do município (${r.representante})` });
        else out.avisos.push(`representante "${String(representante).trim()}" difere do da cobertura (${r.representante}), que não está nas opções do Pipefy`);
    }
    return out;
}

// REVISÃO ÚNICA DA VENDA (André, 18/12/2026): uma passada só por venda da janela, olhando TODOS os campos que o Motor PCI define e as consequências entre eles.
// "Campo vazio" = vazio, "0", "Sem ..." ou "Não ..." (preenchido mas não resolve nada). Regras do André:
//  • placeholder em Revenda/Loja, Representante, PCI e Segmento é CORRIGIDO em qualquer venda da janela (inclusive antes de 03/12), com o Motor em confiança alta;
//  • PCI acompanha a revenda: se o plano trocou a revenda, o PCI vira o do Motor no mesmo pacote (ex.: Paulo Zortaka, "Sem revenda" + PCI 5 → Ultra + PCI 6);
//  • valor real diferente do Motor: PCI só vira proposta; Representante real diferente só é trocado em venda desde 03/12 (dinheiro retroativo), antes é proposta;
//  • Valor total, Classe de preço preenchida e responsável nunca são trocados aqui (alerta/proposta).
const ehPlaceholder = v => { const s = semAcento(v).trim(); return !s || /^0+([.,]0+)?$/.test(s) || /^sem\b/.test(s) || /^n[aã]o\b/.test(s); };
function planejarRevisaoVenda({ base, analise, acess, podeGravar, opcoes = {} }) {
    const out = { aplicar: [], propor: [], avisos: [] };
    const r = analise && analise.resultado;
    if (acess || !r || r.estado !== "definido" || r.confianca !== "alta" || !analise.origem || analise.origem.origem !== "boxer") return out;
    if (analise.catalogo && (analise.catalogo.tipo === "acessorio" || analise.catalogo.tipo === "consumivel")) return out;
    const k = A.pciKey(base.pci);
    if (k && !/^PCI([1-9]|1[01])$/.test(k)) return out;   // 12/12A/12B, 13 a 19 e X são decisão da revenda ou do Portal
    const Agente = require("./motorPciAgente.service");
    const igual = (a, b) => semAcento(a).replace(/[^a-z0-9]/g, "") === semAcento(b).replace(/[^a-z0-9]/g, "");
    let revendaMudou = false;
    // 1) Revenda
    if (ehPlaceholder(base.revenda) && r.revenda) {
        const opc = Agente.opcaoDoPipefy(opcoes.revenda, r.revenda.nome);
        if (opc) { out.aplicar.push({ campo: "revenda_loja", rotulo: "Revenda/Loja", de: base.revenda, para: opc, motivo: `o Motor achou a revenda ${r.revenda.nome} a ${r.revenda.km} km (dentro do raio)` }); revendaMudou = true; }
        else out.avisos.push(`revenda "${base.revenda || "(vazio)"}", mas há ${r.revenda.nome} a ${r.revenda.km} km e ela não está nas opções do Pipefy`);
    } else if (!ehPlaceholder(base.revenda)) {
        const noRaio = r.revendasNoRaio || [];
        if (!noRaio.length) out.avisos.push(`revenda "${base.revenda}" no card, mas o Motor não achou nenhuma revenda no raio`);
        else if (!noRaio.some(x => igual(x.nome, base.revenda))) out.avisos.push(`revenda "${base.revenda}" não está entre as do raio (${noRaio.slice(0, 3).map(x => `${x.nome} ${x.km} km`).join("; ")})`);
    }
    // 2) PCI (consequência da revenda)
    const plPci = planejarPci({ pciCard: base.pci, analise });
    if (plPci) {
        const vazioPci = ehPlaceholder(base.pci);
        const item = { campo: "perfil_pci", rotulo: "PCI", de: base.pci || "(vazio)", para: plPci.para, motivo: `o Motor PCI definiu ${plPci.para} com confiança alta${revendaMudou ? " (a revenda mudou, então o PCI acompanha)" : ""}` };
        // Revenda e Representante do card JÁ batem com o que o Motor derivou (ou ambos "Sem"): só o PCI está fora da linha, então é troca segura (André, 21/12/2026: Dione e Pollo)
        const revBate = r.revenda ? igual(base.revenda, r.revenda.nome) : ehPlaceholder(base.revenda);
        const repBate = r.representante ? igual(base.representante, r.representante) : ehPlaceholder(base.representante);
        if (!vazioPci && !revendaMudou && revBate && repBate) item.motivo += "; a revenda e o representante do card já conferem com o Motor, só o PCI estava fora";
        (vazioPci || revendaMudou || (revBate && repBate) ? out.aplicar : out.propor).push(item);
    }
    // 3) Representante
    if (r.representante) {
        const opcR = Agente.opcaoDoPipefy(opcoes.representante, r.representante);
        if (ehPlaceholder(base.representante)) {
            if (opcR) out.aplicar.push({ campo: "representante", rotulo: "Representante", de: base.representante, para: opcR, motivo: `a cobertura do município tem o representante ${r.representante}` });
            else out.avisos.push(`representante "${base.representante || "(vazio)"}", mas a cobertura indica ${r.representante} e ele não está nas opções do Pipefy`);
        } else if (!igual(base.representante, r.representante) && !require("./influenciadores").mantemRepresentante(base.representante)) {
            if (opcR) (podeGravar ? out.aplicar : out.propor).push({ campo: "representante", rotulo: "Representante", de: String(base.representante).trim(), para: opcR, troca: true, motivo: `o representante do card difere do da cobertura do município (${r.representante})` });
            else out.avisos.push(`representante "${String(base.representante).trim()}" difere do da cobertura (${r.representante}), que não está nas opções do Pipefy`);
        }
    }
    // 4) Segmento
    const sug = r.segmentoSugerido && analise.produto && !analise.produto.fraca && analise.produto.confianca === "alta" ? (opcoes.segmento || []).find(o => semAcento(o).trim() === semAcento(r.segmentoSugerido).trim()) : null;
    if (sug && ehPlaceholder(base.segmento) && semAcento(base.segmento).trim() !== semAcento(sug).trim()) out.aplicar.push({ campo: "segmento_de_produto", rotulo: "Segmento de produto", de: base.segmento || "(vazio)", para: sug, motivo: "produto identificado pela máquina de interesse (Motor PCI)" });
    return out;
}

async function opcoesRevendaRep(d) {
    if (d._opcoesRR) return d._opcoesRR;
    const r = await d.pipefyFetch(`query($id: ID!) { pipe(id: $id) { start_form_fields { id options } } }`, { id: PIPE_ID });
    const f = id => ((r.pipe.start_form_fields.find(x => x.id === id) || {}).options) || [];
    return (d._opcoesRR = { revenda: f("revenda_loja"), representante: f("representante"), maquina: f("m_quina_de_interesse"), segmento: f("segmento_de_produto") });
}

// RODÍZIO (André, 09/12/2026): quando há mais casos que o limite da rodada, o ponto de partida avança a cada janela de 6 horas (sem guardar estado), para nenhum card ficar
// para trás. Cada rodada trata exatamente `max` casos e a seguinte começa onde esta parou.
function rodizioInicio(total, max, agora = Date.now()) {
    if (total <= max) return 0;
    return (Math.floor(agora / (6 * 3600 * 1000)) * max) % total;
}
const girar = (lista, inicio) => [...lista.slice(inicio), ...lista.slice(0, inicio)];

// Card ABERTO de consumível/acessório com PCI real (inclusive 12, 12A e 12B, que levariam o lead à revenda): volta para "Sem PCI" + "Não se aplica" e fica na Boxer (André, 09/12/2026).
async function verificarAcessoriosAbertos(cards, d, { aplicar = false, registrar = async () => {}, feito = () => {} } = {}) {
    const r = { examinados: 0, corrigidos: 0 };
    for (const raw of cards) {
        if (r.examinados >= MAX_RR_ABERTOS) break;
        if (!FASES_ABERTAS.has(raw.current_phase && raw.current_phase.name) || !dentroDaJanelaPortal(raw)) continue;
        const pciK = A.pciKey(campoDoCard(raw, "perfil_pci"));
        if (!pciK || pciK === "PCIX" || /^PCI1[3-9]/.test(pciK)) continue;   // 13 a 16 são leads da revenda pelo Portal: não mexe
        let cls = { tipo: null };
        try { cls = await Catalogo.classificarMaquina(campoDoCard(raw, "m_quina_de_interesse")); } catch (e) { continue; }
        if (cls.tipo !== "acessorio" && cls.tipo !== "consumivel") continue;
        r.examinados++;
        const c = { id: String(raw.id), titulo: raw.title || "" };
        const de = campoDoCard(raw, "perfil_pci");
        const why = `a máquina de interesse "${cls.item || ""}" é ${cls.tipo === "consumivel" ? "consumível" : "acessório/ferramenta"} (${cls.fonte === "tabela_de_precos" ? "tabela de preços Boxer" : "lista do escopo BMax"}): não tem PCI de máquina e não vai para a revenda`;
        if (aplicar) {
            const vivo = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: c.id })).card;
            if (!vivo || A.pciKey(campoDoCard(vivo, "perfil_pci")) !== pciK) continue;
            await d.updateCardField(c.id, "perfil_pci", "Sem PCI"); await registrar(c, "pci", "perfil_pci", de, "Sem PCI", why);
            const seg = campoDoCard(vivo, "segmento_de_produto");
            if (A.produtoKey(seg)) { await d.updateCardField(c.id, "segmento_de_produto", "Não se aplica"); await registrar(c, "campo", "segmento_de_produto", seg, "Não se aplica", why); }
            await d.createComment(c.id, `🤖 Auditor: PCI corrigido de ${de} para "Sem PCI" e segmento para "Não se aplica": ${why}.`);
            r.corrigidos++;
        }
        feito(c, `${aplicar ? "corrigiu" : "corrigiria"} ${de} para "Sem PCI" (${why})`);
    }
    return r;
}

const MAX_RR_ABERTOS = 10;
// Cards ABERTOS com "Sem revenda"/"Sem representante" incoerentes: corrige com certeza (Motor alta) e avisa o que é só conferência. Nunca mexe em card que já tem revenda/representante real.
async function verificarRevendaRepAbertos(cards, d, { aplicar = false, registrar = async () => {}, feito = () => {}, duvida = () => {} } = {}) {
    const r = { examinados: 0, corrigidos: 0, candidatos: 0 };
    const fila = cards.filter(raw => {
        if (!FASES_ABERTAS.has(raw.current_phase && raw.current_phase.name) || !dentroDaJanelaPortal(raw)) return false;
        const pci = campoDoCard(raw, "perfil_pci"), revenda = campoDoCard(raw, "revenda_loja"), rep = campoDoCard(raw, "representante");
        const semRev = /^sem\s*revenda$/.test(semAcento(revenda)), semRep = /^sem\s*representante$/.test(semAcento(rep));
        return (semRev || semRep) && !!A.pciKey(pci) && !/^PCI(1[2-9]|X)/.test(A.pciKey(pci));   // só PCI 1 a 11 (lead da Boxer); 12 em diante o Portal conduz
    });
    r.candidatos = fila.length;
    for (const raw of girar(fila, rodizioInicio(fila.length, MAX_RR_ABERTOS))) {
        if (r.examinados >= MAX_RR_ABERTOS) break;
        const pci = campoDoCard(raw, "perfil_pci"), revenda = campoDoCard(raw, "revenda_loja"), rep = campoDoCard(raw, "representante");
        r.examinados++;
        const c = { id: String(raw.id), titulo: raw.title || "" };
        const an = await analisarSeguro(raw, d);
        if (!an) continue;
        const pl = planejarRevendaRep({ revenda, representante: rep, analise: an, opcoes: await opcoesRevendaRep(d) });
        for (const a of pl.avisos) duvida(c, "revenda_rep_conferir", a);
        pl.plano = pl.plano.filter(x => !x.troca);   // troca de representante já preenchido só vale para venda fechada (verificarVendidos)
        if (!pl.plano.length) continue;
        const notas = [];
        for (const x of pl.plano) {
            if (aplicar) {
                const vivo = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: c.id })).card;
                const atual = vivo ? campoDoCard(vivo, x.campo) : x.de;
                if (!/^sem\s/.test(semAcento(atual))) continue;   // alguém já preencheu entre a leitura e agora
                await d.updateCardField(c.id, x.campo, x.para);
                await registrar(c, "campo", x.campo, x.de, x.para, "coerência com o Motor PCI: " + x.motivo);
                notas.push(`${x.rotulo}: ${x.de} → ${x.para} (${x.motivo}).`); r.corrigidos++;
            }
            feito(c, `${aplicar ? "corrigiu" : "corrigiria"} ${x.rotulo} de "${x.de}" para "${x.para}" (${x.motivo})`);
        }
        if (aplicar && notas.length) await d.createComment(c.id, "🤖 Auditor: " + notas.join(" "));
    }
    return r;
}

// MÁQUINA DE INTERESSE VAZIA (André, 10/12/2026): o modelo costuma estar escrito em Aplicação, Notas, Produtos, Produto recomendado, Histórico da conversa ou
// nos comentários (ex.: TUBOARTE: "Plasma HARDCUT 82 CNC" e "Comprou cut 82"). Devolve a opção do Pipefy quando os textos citam UM único modelo; com dois ou
// mais modelos diferentes não adivinha. Opções genéricas (Outro, Não sabe, Consumíveis, Laser sem modelo, Robô) nunca são escolhidas pelo texto.
const MAQ_GENERICAS = /^(outro|nao sabe|consumiveis|laser \(modelo nao informado\)|robo \/ braco robotico)$/;
function maquinaDosTextos(opcoes, textos) {
    const compacto = s => semAcento(s).replace(/[^a-z0-9]/g, "");
    const texto = compacto((textos || []).filter(Boolean).join(" | "));
    if (!texto) return null;
    const achadas = new Set();
    for (const o of opcoes || []) {
        if (MAQ_GENERICAS.test(semAcento(o).trim())) continue;
        const k = compacto(o);
        const chaves = new Set([k]);
        if (/^hard/.test(k) && k.length > 6) chaves.add(k.slice(4));                       // "Hardcut 82" também como "cut 82"
        const pal = String(o).trim().split(/\s+/);
        if (pal.length >= 2) { const resto = compacto(pal.slice(1).join(" ")); if (resto.length >= 5 && /\d/.test(resto) && /[a-z]/.test(resto)) chaves.add(resto); }   // "Laser LQ1250" -> "lq1250"
        if ([...chaves].some(c => c.length >= 4 && texto.includes(c))) achadas.add(o);
    }
    // "Hardcut 105X" contém "Hardcut 10..."? não: as chaves são o nome inteiro; mas descarta a opção contida em outra achada (ex.: "Migflex 250" x "Migflex 2500")
    const lista = [...achadas].filter(o => ![...achadas].some(x => x !== o && compacto(x).includes(compacto(o))));
    return lista.length === 1 ? lista[0] : null;
}

async function verificarVendidos(cards, d, opts = {}) {
    const { aplicar = false, registrar = async () => {}, feito = () => {} } = opts;
    const r = { total: 0, incompletos: 0, recentes: 0, antigos: 0, porCampo: {}, alertas: [], corrigidos: 0 };
    let tratados = 0;
    const fila = [];   // casos que precisam de conferência (triagem barata, sem rede); depois tratados em rodízio
    const respPorCard = new Map();   // responsável de cada card vendido (topo ou formulário), para o relatório não dizer "sem responsável" à toa
    for (const raw of cards) {
        if (!ehFaseVendida(raw.current_phase && raw.current_phase.name)) continue;
        r.total++;
        const cnpj = String(campoDoCard(raw, "cnpj")).replace(/\D/g, "");
        const neg = d.papeis && d.papeis.get(cnpj);
        const base = { pci: campoDoCard(raw, "perfil_pci"), cnpj, valorTotal: campoDoCard(raw, "valor_total"), revenda: campoDoCard(raw, "revenda_loja"), representante: campoDoCard(raw, "representante"), classePreco: campoDoCard(raw, "classe_de_pre_o"), responsavel: ((raw.assignees || [])[0] || {}).name || campoDoCard(raw, "respons_vel"), papelRevenda: !!(neg && neg.revenda) };
        const janela = dentroDaJanelaPortal(raw);
        respPorCard.set(String(raw.id), String(base.responsavel || "").replace(/^\[\s*"?|"?\s*\]$/g, "").trim());
        // FORA DO FUNIL DO PORTAL (André, 10/12/2026): venda com "RD: BMAX" (a revenda vendeu sozinha) ou "RD: Revenda" sem "RD: Indústria" não é venda
        // Indústria: não gera comissão nem entra no Portal, então não se cobra classe, revenda, representante etc. Ex.: Alpha Industrial Solutions (12A antigo
        // do funil BMAX do RD). O 12A vendido com a etiqueta "12A – Vendido (revenda)" é lido como Indústria (etiquetasEfetivas) e continua cobrado.
        const efet = require("./etiquetasEfetivas").etiquetasEfetivasDoCard(raw);
        // PCI 12A VENDIDO (André, 10/12/2026): quem vendeu foi a revenda; não se cobra mais como venda Indústria (classe, revenda, representante...) e não vira
        // dúvida. Vale para o 12A com a etiqueta "12A – Vendido (revenda)" e para o 12A antigo do funil BMAX. Só o CEP vazio continua sendo preenchido.
        const vendido12a = A.pciKey(base.pci) === "PCI12A" || ((raw.labels || []).some(l => /^12a\s*[–—-]\s*vendido/i.test(String(l && l.name || "").trim())));
        const foraDoPortal = vendido12a || (!efet.includes("RD: Indústria") && efet.some(e => e === "RD: BMAX" || e === "RD: Revenda"));
        const lac0 = foraDoPortal ? [] : Pistas.lacunasDoVendido(base);
        if (lac0.length) r.incompletos++;
        // CEP (André, 09/12/2026): o campo CEP é obrigatório em todo card do BMax; vazio = o auditor busca o CEP do CNPJ (BrasilAPI) e preenche, sem exceção de data.
        const cepVazio = !campoDoCard(raw, "cep").trim() && cnpj.length === 14;
        // fora da janela do Portal (legado) ou fora do funil: só o CEP vazio é preenchido (10/12/2026: antes o legado ficava sem CEP, ex. MACOL); nada mais é tocado
        // 14/12/2026: 12A vendido / fora do funil também recebe o Representante quando está VAZIO (cobertura do município); "Sem representante" é resposta e não se mexe.
        const repVazio = vendido12a && janela && cnpj.length === 14 && !String(base.representante || "").trim();
        // REGRA FIXA (André, 15/12/2026): TODA ação do auditor fica dentro da janela do Portal. Card fora dela (legado) permanece como está, mesmo com dado faltando: não recebe CEP nem nada.
        if (!janela) { if (lac0.length) r.antigos++; continue; }
        if (foraDoPortal) { if (cepVazio || repVazio) fila.push({ raw, cnpj, base, soCep: true, cepVazio, repVazio }); continue; }
        // ACESSÓRIO/CONSUMÍVEL pelo NOME da máquina de interesse (tabela de preços Boxer): a resposta certa é "Sem PCI" + "Não se aplica", nunca PCI de máquina.
        let cls = { tipo: null };
        try { cls = await Catalogo.classificarMaquina(campoDoCard(raw, "m_quina_de_interesse")); } catch (e) { cls = { tipo: null }; }
        const acess = cls.tipo === "acessorio" || cls.tipo === "consumivel";
        const pciK = A.pciKey(base.pci), semPci = A.ehSemPci(base.pci);
        const pciRealEmAcessorio = acess && !!pciK && pciK !== "PCIX";
        const precisaCoerencia = semPci && !acess;
        // "SEM PCI" = fora do projeto BMax, não gera comissão (André, 18 e 21/12/2026): Revenda tem que ser "Sem revenda" e Representante "Sem representante" (consumível/acessório também Segmento "Não se aplica")
        const ehSem = (v, txt) => semAcento(v).trim() === txt;
        const semPciComRR = semPci && (!ehSem(base.revenda, "sem revenda") || !ehSem(base.representante, "sem representante") || (acess && semAcento(campoDoCard(raw, "segmento_de_produto")).trim() !== "nao se aplica"));
        const precisaRR = !acess && (!pciK || /^PCI([1-9]|1[01])$/.test(pciK)) && (ehPlaceholder(base.revenda) || ehPlaceholder(base.representante) || (!!pciK && ehPlaceholder(campoDoCard(raw, "segmento_de_produto"))) || semPci);   // revisão única (18/12/2026): placeholder = vazio, "0", "Sem ..." ou "Não ..."
        // VENDA NOVA de consumível/acessório (fechada desde o marco): o André é avisado SEMPRE, porque a equipe não deveria vender peça de reposição (09/12/2026)
        const mF = /(\d{2})\/(\d{2})\/(\d{4})/.exec(campoDoCard(raw, "data_de_fechamento"));
        const vendaAcessorioNova = acess && !!mF && new Date(`${mF[3]}-${mF[2]}-${mF[1]}T12:00:00-03:00`) >= MARCO_VENDIDOS;
        if (!lac0.length && !cepVazio && !precisaCoerencia && !pciRealEmAcessorio && !precisaRR && !vendaAcessorioNova && !semPciComRR) continue;
        fila.push({ raw, cnpj, base, lac0, cepVazio, cls, acess, pciK, semPci, pciRealEmAcessorio, precisaCoerencia, precisaRR, vendaAcessorioNova, janela, semPciComRR });
    }
    r.candidatos = fila.length;
    // CEP vazio: busca o CEP do cadastro do CNPJ (BrasilAPI) e grava; nunca altera um CEP existente nem outro campo
    const preencherCep = async (c, link, cnpj, raw, obterAn, notas) => {
        const a3 = await obterAn();
        const camposCep = (a3 ? planejarCampos({ c: { cep: "", cidade: "", segmento: "x", estado: "x" }, analise: a3, opcoes: {}, soCep: true }) : []).filter(x => x.campo === "cep");
        if (!camposCep.length) { r.alertas.push({ card: c.id, titulo: c.titulo, link, tipo: "cep_nao_encontrado", motivo: `card vendido sem CEP e não consegui o CEP do CNPJ ${cnpj} na BrasilAPI/Receita (consulta fora do ar ou CNPJ sem endereço). Preencher o CEP no card` }); return; }
        if (!aplicar) { for (const x of camposCep) feito(c, `preencheria ${x.rotulo} do card vendido: ${x.para} (${x.origem})`); return; }
        const vivo = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: c.id })).card;
        if (vivo && String(campoDoCard(vivo, "cep") || "").trim()) return;
        for (const x of camposCep) { await d.updateCardField(c.id, x.campo, x.para); await registrar(c, "campo", x.campo, x.de, x.para, "CEP do cadastro do CNPJ (BrasilAPI)"); notas.push(`${x.rotulo} preenchido: ${x.para} (${x.origem}).`); feito(c, `preencheu ${x.rotulo} do card vendido: ${x.para} (${x.origem})`); r.corrigidos++; }
    };
    // PRIORIDADE (André, 10/12/2026): a fila chegou a 427 vendas e um caso como o TUBOARTE esperava até 14 dias. Primeiro as vendas com pendência real (rodízio de
    // MAX_VENDIDOS_POR_RODADA, com o Motor); depois, numa fila própria e barata, as que só precisam do CEP (só consulta o CNPJ, sem o Motor).
    const prio = fila.filter(x => !x.soCep), soCepFila = fila.filter(x => x.soCep);
    r.filaPrioritaria = prio.length; r.filaCep = soCepFila.length;
    const ordem = [...girar(prio, rodizioInicio(prio.length, MAX_VENDIDOS_POR_RODADA)), ...girar(soCepFila, rodizioInicio(soCepFila.length, MAX_CEP_POR_RODADA))];
    let cepsFeitos = 0;
    for (const it of ordem) {
        const { raw, cnpj, base, lac0, cepVazio, cls, acess, pciK, semPci, pciRealEmAcessorio, precisaCoerencia, precisaRR, vendaAcessorioNova, semPciComRR } = it;
        const c = { id: String(raw.id), titulo: raw.title || "" };
        const link = `https://app.pipefy.com/open-cards/${c.id}`;
        if (it.soCep) {   // legado/fora do funil/12A vendido: só o CEP, pelo cadastro do CNPJ
            if (cepsFeitos >= MAX_CEP_POR_RODADA) continue;
            cepsFeitos++;
            if (it.repVazio) {
                try {
                    const an = await analisarSeguro(raw, d);
                    const rep = an && an.resultado && an.resultado.representante;
                    const opc = await opcoesRevendaRep(d).catch(() => ({}));
                    const nome = rep && require("./motorPciAgente.service").opcaoDoPipefy(opc.representante, rep);
                    if (nome) {
                        if (!aplicar) feito(c, `preencheria Representante do card vendido: ${nome} (cobertura do município)`);
                        else {
                            const vivoR = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: c.id })).card;
                            if (vivoR && !String(campoDoCard(vivoR, "representante") || "").trim()) {
                                await d.updateCardField(c.id, "representante", nome);
                                await registrar(c, "campo", "representante", null, nome, "cobertura do município (Motor PCI)");
                                await d.createComment(c.id, `🤖 Auditor: Representante preenchido: ${nome} (cobertura do município / representante da revenda no raio).`);
                                feito(c, `preencheu Representante do card vendido: ${nome} (cobertura do município)`); r.corrigidos++;
                            }
                        }
                    }
                } catch (e) { /* sem o Motor nesta rodada: tenta de novo na próxima */ }
            }
            if (!it.cepVazio) continue;
            let info = null;
            try { info = await d.motor.consultarCnpj(cnpj, (d._ctxCnpj = d._ctxCnpj || { cache: { cnpj: new Map() } })); } catch (e) { info = null; }
            const cep = info && /^\d{8}$/.test(String(info.cep || "")) ? String(info.cep) : null;
            if (!cep) continue;   // venda antiga sem CEP achado: não vira alerta (só ruído); tenta de novo no próximo rodízio
            if (!aplicar) { feito(c, `preencheria CEP do card vendido: ${cep} (cadastro do CNPJ, ${info.fonte || "Receita"})`); continue; }
            const vivo = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: c.id })).card;
            if (vivo && String(campoDoCard(vivo, "cep") || "").trim()) continue;
            await d.updateCardField(c.id, "cep", cep);
            await registrar(c, "campo", "cep", null, cep, `CEP do cadastro do CNPJ (${info.fonte || "Receita"})`);
            await d.createComment(c.id, `🤖 Auditor: CEP preenchido: ${cep} (cadastro do CNPJ na ${info.fonte || "Receita"}).`);
            feito(c, `preencheu CEP do card vendido: ${cep} (cadastro do CNPJ, ${info.fonte || "Receita"})`); r.corrigidos++;
            continue;
        }
        if (tratados >= MAX_VENDIDOS_POR_RODADA) {
            // passou do orçamento de leituras desta rodada: ainda assim avisa (só com o que já está no card), senão estes cards nunca seriam alcançados
            for (const l of lac0 || []) r.porCampo[l.campo] = (r.porCampo[l.campo] || 0) + 1;
            if (lac0 && lac0.length) r.alertas.push({ card: c.id, titulo: c.titulo, link, tipo: "vendido_incompleto", motivo: `card vendido com campo obrigatório vazio: ${lac0.map(l => l.campo).join(", ")}. O auditor ainda não analisou este card (fila de ${prio.length} vendas com pendência, ${MAX_VENDIDOS_POR_RODADA} por rodada, em rodízio): na próxima vez ele tenta preencher e diz o motivo do que não conseguir` });
            continue;
        }
        const dt = await dataDoVendido(raw, d);
        const podeGravar = !!(dt && dt >= MARCO_VENDIDOS);   // TROCAR valor existente: só venda desde o marco; antes disso só propõe (comissão em jogo)
        const podeGravarVazio = true;   // campo VAZIO é preenchido em toda venda da janela do projeto (09/12/2026); o que já tem valor nunca é trocado aqui
        tratados++; podeGravar ? r.recentes++ : (r.historicos = (r.historicos || 0) + 1);
        let an; const obterAn = async () => (an === undefined ? (an = await analisarSeguro(raw, d)) : an);
        const textos = [campoDoCard(raw, "notas"), campoDoCard(raw, "aplica_o"), campoDoCard(raw, "hist_rico_da_conversa"), campoDoCard(raw, "produtos"), Pistas.textoDosComentarios(await comentariosDe(c.id, d))];
        const pistas = Pistas.extrairPistas(textos);
        const planos = [];
        const motivoAcess = `a máquina de interesse "${cls.item || ""}" é ${cls.tipo === "consumivel" ? "consumível" : "acessório/ferramenta"} (${cls.fonte === "tabela_de_precos" ? `tabela de preços Boxer${cls.modelo ? ": " + cls.modelo : ""}` : "lista do escopo BMax"}): não tem PCI de máquina`;
        if (!base.pci.trim()) {
            if (acess) {
                planos.push({ campo: "perfil_pci", rotulo: "PCI", lacuna: "PCI", para: "Sem PCI", origem: motivoAcess });
                const seg = campoDoCard(raw, "segmento_de_produto");
                if (A.produtoKey(seg)) planos.push({ campo: "segmento_de_produto", rotulo: "Segmento de produto", lacuna: null, para: "Não se aplica", origem: motivoAcess });
            } else { const a1 = await obterAn(); const plano = a1 && planejarPci({ pciCard: "", analise: a1 }); if (plano) planos.push({ campo: "perfil_pci", rotulo: "PCI", lacuna: "PCI", para: plano.para, origem: "Motor PCI com confiança alta (máquina, localização pelo CEP/CNPJ e conversa)" }); }
        }
        if (!acess && (!base.revenda.trim() || !base.representante.trim())) {
            const a5 = await obterAn(), r5 = a5 && a5.resultado;
            if (r5 && r5.estado === "definido" && r5.confianca === "alta" && a5.origem && a5.origem.origem === "boxer") {
                const opc = await opcoesRevendaRep(d).catch(() => ({}));
                const Ag = require("./motorPciAgente.service");
                const why = "Motor PCI com confiança alta (localização pelo CEP/CNPJ e cobertura do município)";
                if (!base.revenda.trim()) { const nome = Ag.opcaoDoPipefy(opc.revenda, r5.revenda ? r5.revenda.nome : "Sem revenda"); if (nome) planos.push({ campo: "revenda_loja", rotulo: "Revenda/Loja", lacuna: "Revenda/Loja", para: nome, origem: why + (r5.revenda ? `: revenda ${r5.revenda.nome} a ${r5.revenda.km} km` : ": nenhuma revenda no raio") }); }
                if (!base.representante.trim()) { const nome = Ag.opcaoDoPipefy(opc.representante, r5.representante || "Sem representante"); if (nome) planos.push({ campo: "representante", rotulo: "Representante", lacuna: "Representante", para: nome, origem: why + (r5.representante ? `: representante ${r5.representante}` : ": cobertura sem representante") }); }
            }
        }
        if (!acess && !campoDoCard(raw, "segmento_de_produto").trim()) {
            const aSeg = await obterAn();
            const nomeSeg = segmentoPelaAnalise(aSeg, (await opcoesRevendaRep(d).catch(() => ({}))).segmento);
            if (nomeSeg) planos.push({ campo: "segmento_de_produto", rotulo: "Segmento de produto", lacuna: null, para: nomeSeg, origem: "produto identificado pela máquina de interesse (Motor PCI)" });
        }
        // PRODUTO PROVÁVEL (André, 17/12/2026): campo "Produtos" vazio — modelo exato com confiança alta, senão o segmento (ver produtoProvavelPelaAnalise)
        if (!acess && !campoDoCard(raw, "produtos").trim()) {
            const aProd = await obterAn();
            const valorProd = aProd && await produtoProvavelPelaAnalise(aProd, pistas.modelos, (await opcoesRevendaRep(d).catch(() => ({}))).segmento, pistas.processos);
            if (valorProd) planos.push({ campo: "produtos", rotulo: "Produtos", lacuna: null, para: valorProd, origem: "produto provável identificado pelo Motor PCI (modelo citado no card/conversa, ou o segmento quando o modelo exato não é conhecido)" });
        }
        // CLASSE DE PREÇO VAZIA (André, 10/12/2026): sai do preço da nota do ZEN ligada ao card (classePrecoNota.service.js); sem nota ou preço fora da tabela, diz o motivo
        let motivoClasse = null;
        // Só vendas fechadas a partir de 01/12/2026 (a tabela 2 atual); nota do ZEN primeiro, sem nota o Valor total do card (só a máquina listada).
        const fechouDesde = !!(dt && dt >= new Date(`${require("./classePrecoNota.service").CLASSE_DESDE}T00:00:00-03:00`));   // data de fechamento ou entrada na fase vendida
        if (!campoDoCard(raw, "classe_de_pre_o").trim() && d.classeDaNota && !fechouDesde) motivoClasse = "venda fechada antes de 01/12/2026: a classe automática só vale da tabela atual em diante (preencher pelo pedido)";
        else if (!campoDoCard(raw, "classe_de_pre_o").trim() && d.classeDaNota) {
            try {
                const uf = (/\(([A-Z]{2})\)/.exec(campoDoCard(raw, "estado")) || [])[1] || null;
                let cn = await d.classeDaNota(c.id, uf);
                if (cn && cn.semNota && d.classeDoValor) {
                    let maqs = []; try { maqs = JSON.parse(campoDoCard(raw, "m_quina_de_interesse") || "[]"); } catch (e) { maqs = [campoDoCard(raw, "m_quina_de_interesse")].filter(Boolean); }
                    const { qtd } = require("./motorPci.service").quantidadeDe([campoDoCard(raw, "produtos"), campoDoCard(raw, "notas")].join(" "));
                    cn = await d.classeDoValor({ valor: campoDoCard(raw, "valor_total"), maquinas: maqs, qtd, uf });
                }
                if (cn && cn.classe) planos.push({ campo: "classe_de_pre_o", rotulo: "Classe de preço", lacuna: "Classe de preço", para: `Classe ${cn.classe}`, origem: cn.origem });
                else motivoClasse = cn ? cn.motivo : null;
            } catch (e) { motivoClasse = "não consegui ler a nota do ZEN nesta rodada"; }
        }
        const maqAtual = campoDoCard(raw, "m_quina_de_interesse").replace(/[\[\]"\s]/g, "");
        if (!maqAtual) {
            const opcM = (await opcoesRevendaRep(d).catch(() => ({}))).maquina;
            const maq = maquinaDosTextos(opcM, [campoDoCard(raw, "aplica_o"), campoDoCard(raw, "notas"), campoDoCard(raw, "produtos"), campoDoCard(raw, "produto_recomendado"), campoDoCard(raw, "hist_rico_da_conversa"), textos[4]]);
            if (maq) planos.push({ campo: "m_quina_de_interesse", rotulo: "Máquina de interesse", lacuna: null, para: [maq], origem: `o modelo ${maq} está escrito no card (aplicação/notas/produtos/comentários)` });
        }
        if (cnpj.length !== 14 && pistas.cnpjs.length === 1) planos.push({ campo: "cnpj", rotulo: "CNPJ", lacuna: "CNPJ", para: pistas.cnpjs[0], origem: "único CNPJ válido escrito nas notas/comentários" });
        const vt = !base.valorTotal.trim() && valorDosProdutos(campoDoCard(raw, "produtos"));
        if (vt) planos.push({ campo: "valor_total", rotulo: "Valor total", lacuna: "Valor total", para: vt, origem: "campo Produtos tem uma única linha 1x" });
        // coerência de um "Sem PCI" já preenchido: o Motor define PCI com confiança alta? Venda fechada: só PROPÕE.
        if (precisaCoerencia && !precisaRR) {   // com a revisão única (precisaRR) o "Sem PCI" é tratado lá, junto com revenda/representante
            const a2 = await obterAn(); const plano = a2 && planejarPci({ pciCard: "", analise: a2 });
            if (plano) {
                feito(c, `PROPÕE trocar "Sem PCI" por ${plano.para} no card vendido (o Motor PCI definiu com confiança alta; venda fechada, só com aprovação)`);
                r.alertas.push({ card: c.id, titulo: c.titulo, link, tipo: "sem_pci_incoerente", motivo: `card vendido está com "Sem PCI", mas o Motor PCI (produto, CEP/CNPJ e conversa) indica ${plano.para} com confiança alta. Conferir se o produto é mesmo fora de máquina/laser/robô; se não for, trocar o PCI e preencher a classe de preço (a comissão depende disso)` });
            }
        }
        // consumível/acessório com PCI de máquina: corrigido em QUALQUER venda da janela (André, 10/12/2026: antes só desde 03/12, ex. USELIGAS e ATUALDRIVES).
        // Não muda dinheiro: venda fora do escopo BMax já não gera comissão (getLeads a descarta) e crédito antigo é avisado no tema 20.
        if (pciRealEmAcessorio && aplicar) {
            const vivo = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: c.id })).card;
            if (vivo && A.pciKey(campoDoCard(vivo, "perfil_pci")) === pciK) {
                await d.updateCardField(c.id, "perfil_pci", "Sem PCI"); await registrar(c, "pci", "perfil_pci", base.pci, "Sem PCI", motivoAcess);
                const seg = campoDoCard(vivo, "segmento_de_produto");
                if (A.produtoKey(seg)) { await d.updateCardField(c.id, "segmento_de_produto", "Não se aplica"); await registrar(c, "campo", "segmento_de_produto", seg, "Não se aplica", motivoAcess); }
                await d.createComment(c.id, `🤖 Auditor: PCI corrigido de ${base.pci} para "Sem PCI" e segmento para "Não se aplica": ${motivoAcess}. A comissão de máquina não vale; conferir crédito já lançado.`);
                feito(c, `corrigiu ${base.pci} para "Sem PCI" no card vendido: ${motivoAcess}`); r.corrigidos++;
            }
            r.alertas.push({ card: c.id, titulo: c.titulo, link, tipo: "pci_em_acessorio", motivo: `card vendido estava com ${base.pci}; o auditor corrigiu para "Sem PCI" porque ${motivoAcess}. Conferir o crédito de comissão/cashback já lançado` });
        } else if (pciRealEmAcessorio) {
            feito(c, `PROPÕE trocar ${base.pci} por "Sem PCI" no card vendido: ${motivoAcess}`);
            r.alertas.push({ card: c.id, titulo: c.titulo, link, tipo: "pci_em_acessorio", motivo: `card vendido com ${base.pci}, mas ${motivoAcess}. Se for isso mesmo, o certo é "Sem PCI" + segmento "Não se aplica" e a comissão de máquina não vale (conferir o crédito já lançado)` });
        }
        if (vendaAcessorioNova) r.alertas.push({ card: c.id, titulo: c.titulo, link, tipo: "venda_consumivel", motivo: `a equipe vendeu ${cls.tipo === "consumivel" ? "consumível" : "acessório/ferramenta"} ("${cls.item || ""}", ${base.valorTotal || "valor não informado"}): peça de reposição não deveria ser vendida pela equipe comercial` });
        if (precisaRR) {
            // REVISÃO ÚNICA (André, 18/12/2026): revenda, PCI, representante e segmento numa passada só; placeholder ("Sem ...", "Não ...", "0", vazio) é corrigido em
            // qualquer venda da janela com o Motor em confiança alta; PCI acompanha a revenda; valor real diferente só vira proposta (representante: troca só desde 03/12).
            const a4 = await obterAn();
            const op4 = await opcoesRevendaRep(d).catch(() => ({}));
            const rev = a4 ? planejarRevisaoVenda({ base: { ...base, segmento: campoDoCard(raw, "segmento_de_produto") }, analise: a4, acess, podeGravar, opcoes: op4 }) : { aplicar: [], propor: [], avisos: [] };
            const feitosRev = [];
            if (aplicar && rev.aplicar.length) {
                const vivoV = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: c.id })).card;
                for (const x of rev.aplicar) {
                    const atual = vivoV ? String(campoDoCard(vivoV, x.campo) || "").trim() : null;
                    if (atual === null || (atual !== String(x.de === "(vazio)" ? "" : x.de).trim())) continue;   // mudou entre a leitura e agora
                    await d.updateCardField(c.id, x.campo, x.para);
                    await registrar(c, x.campo === "perfil_pci" ? "pci" : "campo", x.campo, atual || null, x.para, "revisão única da venda: " + x.motivo);
                    feitosRev.push(x); r.corrigidos++;
                    feito(c, `corrigiu ${x.rotulo} de "${x.de}" para "${x.para}" no card vendido: ${x.motivo}`);
                }
                if (feitosRev.length) await d.createComment(c.id, "🤖 Agente (revisão da venda): " + feitosRev.map(x => `${x.rotulo}: "${x.de}" → "${x.para}" (${x.motivo})`).join("; ") + ". A comissão é recalculada pelo Portal.");
            }
            const restantes = [...(aplicar ? rev.aplicar.filter(x => !feitosRev.includes(x)) : rev.aplicar), ...rev.propor];
            const linhas = [...restantes.map(x => `${x.rotulo}: "${x.de}" → "${x.para}" (${x.motivo})`), ...rev.avisos];
            if (linhas.length) {
                for (const x of restantes) feito(c, `${aplicar ? "PROPÕE" : "corrigiria/propõe"} ${x.rotulo} "${x.para}" no card vendido: ${x.motivo}`);
                r.alertas.push({ card: c.id, titulo: c.titulo, link, tipo: "revenda_rep_incoerente", motivo: `card vendido que não fecha com o Motor PCI: ${linhas.join("; ")}. Venda fechada: conferir antes de alterar (a comissão depende disso)` });
            }
        }
        // Sem PCI => Sem revenda + Sem representante (+ "Não se aplica" em consumível/acessório). Lê o card ao vivo: só mexe se ainda estiver em "Sem PCI" (a revisão acima pode ter trocado o PCI).
        if (semPciComRR) {
            const op5 = await opcoesRevendaRep(d).catch(() => ({}));
            const Ag = require("./motorPciAgente.service");
            const alvo = [["revenda_loja", "Revenda/Loja", base.revenda, Ag.opcaoDoPipefy(op5.revenda, "Sem revenda")], ["representante", "Representante", base.representante, Ag.opcaoDoPipefy(op5.representante, "Sem representante")]];
            if (acess) alvo.push(["segmento_de_produto", "Segmento de produto", campoDoCard(raw, "segmento_de_produto"), Ag.opcaoDoPipefy(op5.segmento, "Não se aplica")]);
            const porque5 = acess ? `${motivoAcess || "consumível/acessório"}; "Sem PCI" não gera comissão e não entra no projeto BMax` : `"Sem PCI" não gera comissão e não entra no projeto BMax`;
            const pend = alvo.filter(([, , de, para]) => para && semAcento(de).trim() !== semAcento(para).trim());
            if (pend.length && aplicar) {
                const vivo5 = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: c.id })).card;
                if (vivo5 && A.ehSemPci(campoDoCard(vivo5, "perfil_pci"))) {
                    const feitos5 = [];
                    for (const [campo, rotulo, de, para] of pend) {
                        const atual = String(campoDoCard(vivo5, campo) || "").trim();
                        if (semAcento(atual) === semAcento(para)) continue;
                        await d.updateCardField(c.id, campo, para);
                        await registrar(c, "campo", campo, atual || null, para, "Sem PCI: " + porque5);
                        feitos5.push(`${rotulo}: "${atual || "(vazio)"}" → "${para}"`); r.corrigidos++;
                        feito(c, `corrigiu ${rotulo} de "${atual || "(vazio)"}" para "${para}" no card vendido: ${porque5}`);
                    }
                    if (feitos5.length) await d.createComment(c.id, `🤖 Auditor: card com "Sem PCI" (${porque5}). ${feitos5.join("; ")}. A comissão é recalculada pelo Portal.`);
                }
            } else if (pend.length) for (const [, rotulo, de, para] of pend) feito(c, `corrigiria ${rotulo} de "${de || "(vazio)"}" para "${para}" no card vendido (Sem PCI)`);
        }
        const feitos = new Set(), notas = [];
        // CEP: sempre preenchido (dado cadastral, não muda comissão). Vem do cadastro do CNPJ na Receita via BrasilAPI.
        if (cepVazio) await preencherCep(c, link, cnpj, raw, obterAn, notas);
        if (aplicar && podeGravarVazio && planos.length) {
            const vivo = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: c.id })).card;   // cache pode estar defasado
            for (const p of planos) {
                if (vivo && String(campoDoCard(vivo, p.campo) || "").trim()) continue;
                await d.updateCardField(c.id, p.campo, p.para);
                await registrar(c, "campo", p.campo, null, p.para, "venda nova: " + p.origem);
                notas.push(`${p.rotulo} preenchido: ${p.para} (${p.origem}).`); feito(c, `preencheu ${p.rotulo} do card vendido: ${p.para} (${p.origem})`); if (p.lacuna) feitos.add(p.lacuna); r.corrigidos++;
            }
        } else if (!podeGravarVazio) for (const p of planos) feito(c, `PROPÕE ${p.rotulo} do card vendido: ${p.para} (${p.origem})`);
        else for (const p of planos) { feito(c, `preencheria ${p.rotulo} do card vendido: ${p.para} (${p.origem})`); if (p.lacuna) feitos.add(p.lacuna); }
        if (aplicar && notas.length) await d.createComment(c.id, "🤖 Auditor: " + notas.join(" "));
        // com "Sem PCI" (já preenchido ou aplicado) a classe de preço é opcional
        const basePos = planos.some(p => p.campo === "perfil_pci" && p.para === "Sem PCI" && feitos.has("PCI")) ? { ...base, pci: "Sem PCI" } : base;
        const falta = Pistas.lacunasDoVendido({ ...basePos, textos }).filter(l => !feitos.has(l.campo));
        if (falta.length) {
            for (const l of falta) r.porCampo[l.campo] = (r.porCampo[l.campo] || 0) + 1;
            // POR QUE NÃO PREENCHEU (André, 10/12/2026): cada campo que ficou vazio sai com o motivo, para a equipe saber o que fazer (ex.: TUBOARTE)
            const porque = porqueNaoPreencheu({ maquina: campoDoCard(raw, "m_quina_de_interesse"), acess, analise: an, pistas, motivoClasse });
            r.alertas.push({ card: c.id, titulo: c.titulo, link, tipo: "vendido_incompleto", motivo: `card vendido com campo obrigatório vazio: ${falta.map(l => l.campo + (l.sugestao ? ` (${l.sugestao})` : "") + (porque(l.campo) ? ` [não preenchi: ${porque(l.campo)}]` : "")).join("; ")}` });   // (10/12/2026) campo VAZIO é sempre gravado (podeGravarVazio), então não há mais "proposta só com aprovação" aqui
        }
    }
    for (const a of r.alertas) if (!a.responsavel && respPorCard.get(String(a.card))) a.responsavel = respPorCard.get(String(a.card));
    return r;
}

// Motivo, em linguagem simples, de o auditor não ter preenchido um campo obrigatório da venda. analise = resposta do Motor PCI (undefined = não consultado).
function porqueNaoPreencheu({ maquina, acess, analise, pistas, motivoClasse = null }) {
    const maq = String(maquina || "").replace(/[\[\]"]/g, "").trim();
    const doMotor = () => {
        if (acess) return "o item vendido é consumível/acessório, sem revenda/representante de máquina";
        if (analise === undefined) return "o Motor PCI não foi consultado nesta rodada";
        if (!analise) return "o Motor PCI não respondeu (tento de novo na próxima rodada)";
        const res = analise.resultado || {};
        if (analise.origem && analise.origem.origem && analise.origem.origem !== "boxer") return `o lead é de origem "${analise.origem.origem}"; o auditor só completa lead da Boxer`;
        if (res.estado !== "definido") return (!maq || /^outro$/i.test(maq))
            ? `Máquina de interesse ${maq ? '"Outro"' : "vazia"} e nenhum modelo escrito em Aplicação/Notas/Produtos/comentários: sem o produto o Motor PCI não define PCI, revenda nem representante (preencher a máquina vendida)`
            : `o Motor PCI não conseguiu definir o PCI${res.motivo ? ` (${String(res.motivo).slice(0, 120)})` : ""}`;
        if (res.confianca !== "alta") return `o Motor PCI ficou com confiança ${res.confianca || "baixa"}; o auditor só grava com confiança alta`;
        return "o nome indicado pelo Motor não existe nas opções do Pipefy";
    };
    return campo => {
        if (campo === "PCI" || campo === "Revenda" || campo === "Revenda/Loja" || campo === "Representante") return doMotor();
        if (campo === "Classe de preço") return motivoClasse || "a classe sai do preço da nota do ZEN, e este card ainda não tem nota ligada";
        if (campo === "CNPJ") return pistas && pistas.cnpjs && pistas.cnpjs.length > 1 ? "há mais de um CNPJ nas notas/comentários" : "nenhum CNPJ escrito nas notas/comentários";
        if (campo === "Valor total") return "o campo Produtos não tem uma única linha \"1x\" com o valor";
        if (campo === "Responsável") return "sem responsável no topo nem no formulário";
        return null;
    };
}

// Grupos de cards ABERTOS de venda (fora "RD: Revenda") com o mesmo CNPJ: um alerta por CNPJ, apontando o card mais antigo e listando os demais.
function planejarDuplicidadeCnpj(cards) {
    const porCnpj = new Map();
    for (const raw of cards || []) {
        const cnpj = String(campoDoCard(raw, "cnpj")).replace(/\D/g, "");
        const fase = raw.current_phase && raw.current_phase.name;
        const etqs = (raw.labels || []).map(l => l.name);
        if (cnpj.length !== 14 || !FASES_ABERTAS.has(fase) || etqs.includes("RD: Revenda")) continue;
        if (!porCnpj.has(cnpj)) porCnpj.set(cnpj, []);
        porCnpj.get(cnpj).push({ id: String(raw.id), titulo: raw.title, fase, criado: raw.created_at, revenda: campoDoCard(raw, "revenda_loja"), pci: campoDoCard(raw, "perfil_pci") });
    }
    const out = [];
    for (const [cnpj, lista] of porCnpj) {
        if (lista.length < 2) continue;
        lista.sort((a, b) => new Date(a.criado || 0) - new Date(b.criado || 0));
        const resumo = lista.map(x => `${x.id} (${x.fase}${x.pci ? ", " + x.pci : ""}${x.revenda ? ", " + x.revenda : ""})`).join(" × ");
        out.push({ card: lista[0].id, titulo: lista[0].titulo, link: `https://app.pipefy.com/open-cards/${lista[0].id}`, tipo: "cnpj_duplicado", motivo: `o CNPJ ${cnpj} tem ${lista.length} cards abertos de venda: ${resumo}. Decida qual fica; o outro deve ser encerrado.` });
    }
    return out;
}
// CARD ABERTO com Segmento "Não se aplica" e PCI vazio: o par certo é "Sem PCI" (André, 14/12/2026, caso Murillo Senff); a regra de consumível/acessório já usa esse par.
const MAX_SEM_PCI_POR_RODADA = 30;
function planejarSemPciPorSegmento(raw) {
    const fase = raw.current_phase && raw.current_phase.name;
    if (!FASES_ABERTAS.has(fase) || !dentroDaJanelaPortal(raw)) return null;
    if (campoDoCard(raw, "perfil_pci").trim()) return null;
    return semAcento(campoDoCard(raw, "segmento_de_produto")).trim() === "nao se aplica" ? { campo: "perfil_pci", rotulo: "PCI", de: "", para: "Sem PCI" } : null;
}
// SEGMENTO DE PRODUTO VAZIO em venda (André, 14/12/2026, caso CAT TRON): o produto vem da máquina de interesse pelo Motor (Máquinas / Laser / Robo); só grava se for opção do Pipefy.
function segmentoPelaAnalise(analise, opcoesSegmento = []) {
    const sug = analise && analise.resultado && analise.resultado.segmentoSugerido;
    if (!sug) return null;
    const k = semAcento(sug).trim();
    return (opcoesSegmento || []).find(o => semAcento(o).trim() === k) || null;
}
// PRODUTO PROVÁVEL (André, 17/12/2026): junto do Segmento de produto, tenta um "palpite" pro campo "Produtos" — nunca sobrescreve um valor já
// existente (só completa vazio, no call site). Com confiança ALTA do Motor (e não "fraca"), tenta achar o modelo EXATO citado no card/conversa
// ou já resolvido na "Máquina de interesse", batendo contra a Tabela de Preços Boxer (catalogoProdutos.service.js) — ambíguo (bate em mais de um
// modelo) não adivinha. Sem modelo exato, mas com o PROCESSO de solda citado em texto livre sem código (ex.: "indicada linha MIG da Boxer") e um
// SÓ processo citado (mais de um = ambíguo, não adivinha), soma com o segmento: "Máquinas (MIG)" — só pra máquina, laser/robô não têm essa
// subdivisão (André, 17/12/2026, achado real: card 1490303625, "Freitas e Torres"). Sem nada disso, ou com confiança menor que alta, cai pro
// segmento puro (Máquinas/Laser/Robo) — a mesma certeza que já bastaria pro campo Segmento de produto.
async function produtoProvavelPelaAnalise(analise, pistasModelos = [], opcoesSegmento = [], pistasProcessos = []) {
    const prod = analise && analise.produto;
    if (!prod || !prod.produto) return null;
    const segmentoOpcao = segmentoPelaAnalise(analise, opcoesSegmento);
    if (prod.confianca === "alta" && !prod.fraca) {
        for (const texto of pistasModelos) {
            const modelo = await Catalogo.encontrarModeloExato(texto);
            if (modelo) return modelo;
        }
        if (analise.catalogo && analise.catalogo.modelo) return analise.catalogo.modelo;
        if (prod.produto === "maquina" && segmentoOpcao && pistasProcessos.length === 1) return `${segmentoOpcao} (${pistasProcessos[0]})`;
    }
    return segmentoOpcao;
}
// DOIS CAMPOS DE CEP (André, 14/12/2026): "CEP" (número, campo antigo) e "CEP da empresa" (texto, com hífen). Os dois ficam sempre preenchidos: o que estiver preenchido copia para o vazio.
// Só mexe quando exatamente um dos dois tem valor; nunca troca valor existente.
const MAX_ESPELHO_CEP_POR_RODADA = 60;
function planejarEspelhoCep(raw) {
    const cep = String(campoDoCard(raw, "cep")).replace(/\D/g, ""), emp = String(campoDoCard(raw, "cep_da_empresa")).replace(/\D/g, "");
    if (cep && !emp) {
        const d8 = cep.length === 7 ? cep.padStart(8, "0") : cep;   // o campo número perde o zero da frente
        return d8.length === 8 ? { campo: "cep_da_empresa", rotulo: "CEP da empresa", de: "", para: `${d8.slice(0, 5)}-${d8.slice(5)}` } : null;
    }
    if (!cep && emp.length === 8) return { campo: "cep", rotulo: "CEP", de: "", para: emp };
    return null;
}
// ESTADO E CIDADE EM VENDA FECHADA (André, 18/12/2026, caso Flavio Alves): a correção de 17/12 só valia para card aberto; venda da janela com Estado/Cidade vazios
// também recebe os dois pelo CEP/CNPJ (só campo vazio, nunca troca). Qualquer funil, nunca Perdidos (só fase de venda), fora da janela nada.
const MAX_GEO_VENDAS_POR_RODADA = 12;
async function completarEstadoCidadeVendas(cards, d, { aplicar = false, registrar = async () => {}, feito = () => {} } = {}) {
    const out = { candidatos: 0, tratados: 0, corrigidos: 0 };
    const alvos = cards.filter(raw => ehFaseVendida(raw.current_phase && raw.current_phase.name) && dentroDaJanelaPortal(raw)
        && (!campoDoCard(raw, "estado").trim() || !campoDoCard(raw, "cidade").trim())
        && !require("./vendasZen.service").ehCnpjDoGrupo(campoDoCard(raw, "cnpj"), [])   // CNPJ do próprio grupo (Tekweld) no card: a cidade viria do endereço da empresa, não do cliente
        && (String(campoDoCard(raw, "cep")).replace(/\D/g, "").length >= 7 || String(campoDoCard(raw, "cnpj")).replace(/\D/g, "").length === 14));
    out.candidatos = alvos.length;
    if (!alvos.length) return out;
    if (!d._opcoes) { const r = await d.pipefyFetch(`query($id: ID!) { pipe(id: $id) { start_form_fields { id options } } }`, { id: PIPE_ID }); const f = id => ((r.pipe.start_form_fields.find(x => x.id === id) || {}).options) || []; d._opcoes = { segmento: f("segmento_de_produto"), estado: f("estado") }; }
    for (const raw of alvos.slice(0, MAX_GEO_VENDAS_POR_RODADA)) {
        const c = estadoDoCard(raw, new Map());
        try {
            const analise = await analisarSeguro(raw, d);
            out.tratados++;
            if (!analise) continue;
            const campos = planejarCampos({ c, analise, opcoes: d._opcoes, soCep: true }).filter(x => x.campo === "estado" || x.campo === "cidade");
            if (!campos.length) continue;
            let vivo = null;
            if (aplicar) vivo = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: String(raw.id) })).card;
            const comentarios = [];
            for (const x of campos) {
                if (aplicar) {
                    if (vivo && campoDoCard(vivo, x.campo).trim()) continue;   // o cache pode estar defasado
                    await d.updateCardField(String(raw.id), x.campo, x.para);
                    await registrar(c, "campo", x.campo, null, x.para, `${x.origem} (venda fechada da janela)`);
                    comentarios.push(`${x.rotulo} preenchido: ${x.para} (${x.origem}).`);
                    out.corrigidos++;
                }
                feito(c, `${aplicar ? "preencheu" : "preencheria"} ${x.rotulo} da venda: ${x.para} (${x.origem})`);
            }
            if (aplicar && comentarios.length) await d.createComment(String(raw.id), "🤖 Agente: " + comentarios.join(" "));
        } catch (e) { logger.warn({ message: "Agente: Estado/Cidade da venda falhou em um card", cardId: raw.id, error: e.message }); }
    }
    return out;
}
// NF NO CARD (André, 18/12/2026): em todo card de venda que o agente ligou a uma nota do ZEN, deixa UM comentário com o número da NF (data e valor). Repete só se a
// nota ligada mudar (o registro em bmax_auditoria_correcoes, tipo "comentario_nf", guarda o número já comentado). Só venda da janela; nunca Perdidos; teto por rodada.
const MAX_COMENTARIOS_NF_POR_RODADA = forca(25, 120);
function textoComentarioNf(notas) {
    const f = n => `NF ${n.numero}${n.data ? ` (emitida em ${String(n.data).slice(8, 10)}/${String(n.data).slice(5, 7)}/${String(n.data).slice(0, 4)}` : " ("}, R$ ${Number(n.total).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`;
    return `🤖 Agente: NF do ZEN ligada a esta venda: ${notas.map(f).join(" + ")}. Conferência feita pelo CNPJ; nenhum dado do card foi alterado por causa disso.`;
}
async function comentarNfLigadas(cards, d, { aplicar = false, registrar = async () => {}, feito = () => {}, sequelize } = {}) {
    const out = { ligadas: 0, pendentes: 0, comentadas: 0 };
    const naJanela = new Map(cards.filter(raw => ehFaseVendida(raw.current_phase && raw.current_phase.name) && dentroDaJanelaPortal(raw)).map(raw => [String(raw.id), raw]));
    if (!naJanela.size) return out;
    const vincs = await sequelize.query(`SELECT card_id::text AS card_id, nf_numeros, nf_ids FROM bmax_venda_vinculo WHERE estado IN ('ok','ok_soma') AND card_id::text IN (:ids)`, { replacements: { ids: [...naJanela.keys()] }, type: QueryTypes.SELECT });
    out.ligadas = vincs.length;
    const feitos = new Set((await sequelize.query(`SELECT card_id::text || '|' || depois AS k FROM bmax_auditoria_correcoes WHERE tipo = 'comentario_nf' AND desfeito_em IS NULL`, { type: QueryTypes.SELECT })).map(r => r.k));
    const pend = vincs.filter(v => v.nf_numeros && !feitos.has(`${v.card_id}|${v.nf_numeros}`));
    out.pendentes = pend.length;
    for (const v of pend.slice(0, MAX_COMENTARIOS_NF_POR_RODADA)) {
        const raw = naJanela.get(v.card_id);
        const ids = (Array.isArray(v.nf_ids) ? v.nf_ids : String(v.nf_ids || "").replace(/[{}]/g, "").split(",")).filter(Boolean).map(Number);
        const nfs = ids.length ? await sequelize.query(`SELECT nf_numero AS numero, data_emissao::text AS data, valor_total AS total FROM bmax_venda_nf WHERE nf_id IN (:ids) ORDER BY nf_numero`, { replacements: { ids }, type: QueryTypes.SELECT }) : [];
        if (!nfs.length) continue;
        const c = { id: v.card_id, titulo: raw.title };
        if (aplicar) {
            await d.createComment(v.card_id, textoComentarioNf(nfs));
            await registrar(c, "comentario_nf", "nf", null, v.nf_numeros, "número da NF do ZEN ligada ao card registrado em comentário");
            out.comentadas++;
        }
        feito(c, `${aplicar ? "comentou" : "comentaria"} a NF ligada: ${v.nf_numeros}`);
    }
    return out;
}
// VENDAS DE REVENDA (André, 18/12/2026): "RD: Revenda" sem "RD: Indústria" em Venda Efetiva, dentro da janela. Interesse = Revenda e, achando a nota do ZEN pelo CNPJ,
// Máquina de interesse, Produtos, Segmento e Valor total a partir dos itens (vendasRevenda.service.js). Só campo vazio; divergência vira alerta. Sem comissão/classe/PCI.
const MAX_VENDAS_REVENDA_POR_RODADA = forca(8, 12);
async function completarVendasRevenda(cards, d, { aplicar = false, registrar = async () => {}, feito = () => {}, duvida = () => {} } = {}) {
    const R = require("./vendasRevenda.service"), V = require("./vendasZen.service");
    const out = { candidatos: 0, tratados: 0, corrigidos: 0 };
    const alvos = cards.filter(raw => {
        if (!ehFaseVendida(raw.current_phase && raw.current_phase.name) || !dentroDaJanelaPortal(raw)) return false;
        const efet = require("./etiquetasEfetivas").etiquetasEfetivasDoCard(raw);
        if (!efet.includes("RD: Revenda") || efet.includes("RD: Indústria") || efet.includes("RD: BMAX")) return false;
        if (String(campoDoCard(raw, "cnpj")).replace(/\D/g, "").length !== 14) return false;
        const maq = campoDoCard(raw, "m_quina_de_interesse").replace(/[\[\]"\s]/g, "");
        return !campoDoCard(raw, "interesse_compra_ou_revenda").trim() || !maq || !campoDoCard(raw, "segmento_de_produto").trim() || !campoDoCard(raw, "valor_total").trim()
            || !campoDoCard(raw, "produtos").trim() || /primeira\s+compra/i.test(campoDoCard(raw, "produtos"));
    }).sort((a, b) => String(b.id).localeCompare(String(a.id)));
    out.candidatos = alvos.length;
    const zen = d.zen || require("./zenNf.service");
    const zenOk = typeof zen.configurado === "function" ? zen.configurado() : true;
    const opc = await opcoesRevendaRep(d).catch(() => ({}));
    for (const raw of alvos.slice(0, MAX_VENDAS_REVENDA_POR_RODADA)) {
        const c = estadoDoCard(raw, new Map());
        const cnpj = String(campoDoCard(raw, "cnpj")).replace(/\D/g, "");
        try {
            let nfs = [];
            const itensPorNota = new Map();
            const precisaNota = !campoDoCard(raw, "m_quina_de_interesse").replace(/[\[\]"\s]/g, "") || !campoDoCard(raw, "segmento_de_produto").trim() || !campoDoCard(raw, "valor_total").trim() || !campoDoCard(raw, "produtos").trim() || /primeira\s+compra/i.test(campoDoCard(raw, "produtos"));
            if (precisaNota && zenOk) {
                const todas = await zen.notasDoCnpj(cnpj);
                nfs = V.paraConferir(todas);
                const fechado = (/(\d{2})\/(\d{2})\/(\d{4})/.exec(campoDoCard(raw, "data_de_fechamento")) || []);
                const ref = fechado[3] ? `${fechado[3]}-${fechado[2]}-${fechado[1]}` : null;
                for (const n of nfs) {
                    if (ref && Math.abs(Math.round((new Date(n.data) - new Date(ref)) / 86400000)) > V.JANELA_DIAS) continue;   // só lê itens/pedido das notas da janela
                    itensPorNota.set(String(n.id), await zen.itensDaNota(n.id));
                    const pid = n.cab && n.cab.pedido_id;
                    if (pid && typeof zen.pedidoDeVenda === "function") { try { const p = await zen.pedidoDeVenda(pid); if (p && Number.isFinite(Number(p.total))) n.pedidoTotal = Number(p.total); } catch (e) { /* sem o pedido vale o total da nota */ } }
                }
            }
            const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(campoDoCard(raw, "data_de_fechamento"));
            let maqs = []; try { maqs = JSON.parse(campoDoCard(raw, "m_quina_de_interesse") || "[]"); } catch (e) { maqs = [campoDoCard(raw, "m_quina_de_interesse")].filter(Boolean); }
            const plano = R.planejarVendaRevenda({
                v: { interesse: campoDoCard(raw, "interesse_compra_ou_revenda"), maquinas: maqs, produtos: campoDoCard(raw, "produtos"), segmento: campoDoCard(raw, "segmento_de_produto"), valor: campoDoCard(raw, "valor_total"), fechadoEm: m ? `${m[3]}-${m[2]}-${m[1]}` : null, criadoEm: String(raw.created_at || "").slice(0, 10) },
                nfs: precisaNota && zenOk ? nfs : [], itensDe: n => itensPorNota.get(String(n.id)) || [], opcoes: { maquina: opc.maquina || [], segmento: opc.segmento || [] },
            });
            if (precisaNota && !zenOk) plano.alertas.push("ZEN não configurado: não deu para procurar a nota");
            out.tratados++;
            for (const a of plano.alertas) duvida(c, "venda_revenda", a);
            if (!plano.campos.length) continue;
            const vivo = aplicar ? (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: String(raw.id) })).card : null;
            const comentarios = [];
            for (const x of plano.campos) {
                if (aplicar) {
                    const atual = vivo ? campoDoCard(vivo, x.campo).replace(/[\[\]"\s]/g, "") : "";
                    const placeholder = x.campo === "produtos" && /primeira\s+compra/i.test(vivo ? campoDoCard(vivo, "produtos") : "");
                    if (atual && !placeholder) continue;   // o cache pode estar defasado: alguém preencheu nesse meio tempo
                    await d.updateCardField(String(raw.id), x.campo, x.para);
                    await registrar(c, "campo", x.campo, placeholder ? campoDoCard(raw, "produtos") : null, Array.isArray(x.para) ? x.para.join(", ") : x.para, x.origem);
                    comentarios.push(`${x.rotulo} preenchido: ${Array.isArray(x.para) ? x.para.join(", ") : x.para.replace(/\n/g, "; ")} (${x.origem}).`);
                    out.corrigidos++;
                }
                feito(c, `${aplicar ? "preencheu" : "preencheria"} ${x.rotulo} em venda de revenda (${x.origem})`);
            }
            if (aplicar && comentarios.length) {
                if (plano.nota) comentarios.push(`NF do ZEN usada: ${plano.nota}.`);
                if (plano.campos.some(x => x.campo === "m_quina_de_interesse")) comentarios.push(...(plano.observacao || []));
                await d.createComment(String(raw.id), "🤖 Agente: " + comentarios.join(" "));
            }
        } catch (e) { logger.warn({ message: "Agente: venda de revenda falhou em um card", cardId: raw.id, error: e.message }); }
    }
    return out;
}
// CORREÇÃO PELA NOTA DO ZEN (André, 18/12/2026): o auditor já descobre, nas checagens 15/23/27, o que o ZEN diz; agora o agente aplica, só em venda da janela e só
// se o campo ainda estiver como o alerta viu (confere ao vivo): (1) Valor total até 1% do ZEN, com UMA nota ligada; (2) Classe já preenchida diferente da classe do
// preço da nota (tabela Boxer); (3) Máquina de interesse "Outro" quando os itens da nota têm opção na lista. Antes/depois ficam em bmax_auditoria_correcoes (desfazer).
// Mês da NF continua com o time. Função pura: devolve o que gravar ou null.
const brlValor = n => Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function planejarCorrecaoPelaNota({ checagem, det, vivo, opcoes = {} }) {
    const VR = require("./vendasRevenda.service");
    const atual = id => String(campoDoCard(vivo, id) || "").trim();
    if (checagem === "venda_valor_exato") {
        const esperado = Number(det.esperado), vc = Number(det.valorCard);
        if (!(esperado > 0) || !(vc > 0) || Math.abs(esperado - vc) / vc > 0.01 || String(det.nota == null ? "" : det.nota).includes("+")) return null;   // só uma nota ligada
        const live = VR.lerValor(atual("valor_total"));
        if (live == null || Math.abs(live - vc) > 0.005) return null;   // mudou depois do alerta
        return { campo: "valor_total", rotulo: "Valor total", antes: atual("valor_total"), para: brlValor(esperado), motivo: `igual ao ZEN (NF ${det.nota}, ${det.diferenca > 0 ? "+" : "-"}R$ ${brlValor(Math.abs(det.diferenca))})` };
    }
    if (checagem === "classe_x_nota") {
        const n = Number(det.classeNota);
        if (!(n >= 1 && n <= 7) || atual("classe_de_pre_o") !== String(det.classeCard || "").trim()) return null;
        return { campo: "classe_de_pre_o", rotulo: "Classe de preço", antes: atual("classe_de_pre_o"), para: `Classe ${n}`, motivo: `preço da nota do ZEN (${det.origem || "tabela Boxer"})` };
    }
    if (checagem === "venda_produto_zen") {
        // Classifica os itens da NF em QUALQUER opção da lista Máquina de interesse (André, 18/12/2026). Troca quando o card está "Outro"/vazio, ou quando a máquina do card
        // não tem nada a ver com a nota (nenhuma opção em comum, ex.: card "Laser LQ1550" e nota de óculos de proteção). Não mexe se o card já bate com parte da nota.
        const lista = v => { try { const x = JSON.parse(v); return (Array.isArray(x) ? x : [x]).map(t => String(t).trim()).filter(Boolean); } catch (e) { return String(v || "").trim() ? [String(v).trim()] : []; } };
        const doAlerta = lista(det.maquinaCard), vivoArr = lista(atual("m_quina_de_interesse"));
        if (JSON.stringify(doAlerta) !== JSON.stringify(vivoArr)) return null;   // mudou depois do alerta
        const m = VR.maquinasDaNf(det.itens, det.tipos, opcoes.maquina);
        if (!m.opts.length) return null;
        const cmp = t => String(t).toLowerCase().replace(/[^a-z0-9]/g, "");
        const outroOuVazio = !vivoArr.length || vivoArr.every(o => cmp(o) === "outro");
        const semNadaEmComum = vivoArr.length > 0 && vivoArr.every(o => !m.opts.some(x => cmp(x) === cmp(o)));
        if (!(outroOuVazio || (semNadaEmComum && !m.semOpcao.length))) return null;
        const para = [...m.opts]; if (outroOuVazio && m.semOpcao.length && (opcoes.maquina || []).includes("Outro")) para.push("Outro");
        const segs = [...new Set(m.opts.map(VR.segmentoDaOpcao))];
        const segAlvo = segs.length === 1 ? (opcoes.segmento || []).find(o => cmp(o) === cmp(segs[0])) : null;
        const extras = segAlvo && cmp(atual("segmento_de_produto")) !== cmp(segAlvo) ? [{ campo: "segmento_de_produto", rotulo: "Segmento de produto", para: segAlvo }] : [];
        return { campo: "m_quina_de_interesse", rotulo: "Máquina de interesse", antes: vivoArr.join(", ") || "(vazio)", para, extras, motivo: `os itens da NF ${det.nota} do ZEN são ${m.opts.join(", ")}` };
    }
    return null;
}
const MAX_CORRECOES_NOTA_POR_RODADA = forca(60, 150);
async function corrigirPelaNotaDoZen(cards, d, { aplicar = false, registrar = async () => {}, feito = () => {}, sequelize } = {}) {
    const out = { candidatos: 0, corrigidos: 0, valor: 0, classe: 0, maquina: 0 };
    const linhas = await sequelize.query(`SELECT checagem, detalhe FROM bmax_auditoria_achados WHERE resolvido_em IS NULL AND checagem IN ('venda_valor_exato','classe_x_nota','venda_produto_zen')`, { type: QueryTypes.SELECT });
    const porId = new Map(cards.map(r => [String(r.id), r]));
    let opcoes = null;
    for (const l of linhas) {
        if (out.corrigidos >= MAX_CORRECOES_NOTA_POR_RODADA) break;
        const det = typeof l.detalhe === "string" ? JSON.parse(l.detalhe) : l.detalhe; const id = String(det.card || "");
        const raw = porId.get(id);
        if (!raw || !ehFaseVendida(raw.current_phase && raw.current_phase.name) || !dentroDaJanelaPortal(raw) || /^perdidos/i.test(String(raw.current_phase && raw.current_phase.name || ""))) continue;
        out.candidatos++;
        try {
            if (!opcoes) opcoes = await opcoesRevendaRep(d).catch(() => ({}));
            const vivo = aplicar ? (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id })).card : raw;
            if (l.checagem === "venda_produto_zen" && Array.isArray(det.itens) && !det.tipos) { det.tipos = []; for (const t of det.itens) { try { det.tipos.push((await Catalogo.classificarMaquina(t)).tipo); } catch (e) { det.tipos.push(null); } } }
            const p = vivo && planejarCorrecaoPelaNota({ checagem: l.checagem, det, vivo, opcoes });
            if (!p) continue;
            const c = { id, titulo: raw.title || "" };
            if (aplicar) {
                await d.updateCardField(id, p.campo, p.para);
                await registrar(c, "campo", p.campo, p.antes || null, Array.isArray(p.para) ? p.para.join(", ") : p.para, "pela nota do ZEN: " + p.motivo);
                for (const x of p.extras || []) { await d.updateCardField(id, x.campo, x.para); await registrar(c, "campo", x.campo, null, x.para, "pela nota do ZEN: " + p.motivo); }
                await d.createComment(id, `🤖 Agente: ${p.extras && p.extras.length ? p.extras.map(x => x.rotulo + " \"" + x.para + "\"").join(" e ") + " também ajustado. " : ""}${p.rotulo} corrigido de "${p.antes}" para "${Array.isArray(p.para) ? p.para.join(", ") : p.para}" (${p.motivo}). A comissão é recalculada pelo Portal.`);
                out.corrigidos++;
            }
            out[p.campo === "valor_total" ? "valor" : p.campo === "classe_de_pre_o" ? "classe" : "maquina"]++;
            feito(c, `${aplicar ? "corrigiu" : "corrigiria"} ${p.rotulo} de "${p.antes}" para "${Array.isArray(p.para) ? p.para.join(", ") : p.para}": ${p.motivo}`);
        } catch (e) { logger.warn({ message: "Agente: correção pela nota do ZEN falhou em um card", cardId: id, error: e.message }); }
    }
    return out;
}
// cardId (André, 17/12/2026): roda a rodada inteira só pra ESSE card, pra testar/conferir uma regra nova (ex.: "produto provável") sem esperar
// o rodízio nem gastar a cota dos outros cards. Acha no cache do Portal; se ainda não estiver lá (card novo), busca ao vivo no Pipefy. Não muda
// nada do resto do comportamento (modo, trava da janela, etc.) — só estreita a lista de cards examinados pra 1.
async function rodar({ modo = modoAtual(), deps = {}, cardId = null } = {}) {
    const sequelize = (deps.sequelize || require("../database").sequelize);
    const P = require("./pipefy.service");
    const d = {
        pipefyFetch: P.pipefyFetch, updateCardField: P.updateCardField, updateCardAssignees: P.updateCardAssignees, createComment: P.createComment, comentarios: id => P.getCardComments(id),
        motor: require("./motorPciDados.service"), blindagem: (cnpj, id) => require("./motorPciBlindagem.service").verificar(sequelize, cnpj, id), ...deps,
    };
    const res = { modo, aplicadas: [], simuladas: [], duvidas: [], erros: [], examinados: 0 };
    const aplicar = modo === "ligado";
    if (aplicar) await garantirTabela(sequelize);

    const buscarCardAoVivo = id => d.pipefyFetch(`query($id: ID!) { card(id: $id) { id title created_at updated_at pipe { id name } current_phase { id name } fields { name value field { id } } assignees { id name email } labels { id name } } }`, { id }).then(r => r.card);
    let cards;
    if (cardId) {
        // card único (André, 17/12/2026): busca SÓ esse card, direto e ao vivo — nunca recarrega o cache do pipe inteiro (fetchAllDealsFromRD),
        // que custaria uma varredura completa de milhares de cards (e cota da API) só pra testar 1.
        const alvo = await buscarCardAoVivo(cardId).catch(() => null);
        if (!alvo) throw new Error(`card ${cardId} não encontrado ao vivo no Pipefy`);
        cards = [alvo];
    } else {
        // cards do pipe (cache do Portal, já atualizado pela leitura do próprio auditor) e membros
        try { await require("./rd.leads.service").fetchAllDealsFromRD(); } catch (e) { /* segue com o que há no cache */ }
        const linhas = await sequelize.query(`SELECT card FROM bmax_pipefy_cache_cards WHERE pipe = :p`, { replacements: { p: PIPE_NOME }, type: QueryTypes.SELECT });
        cards = linhas.map(r => (typeof r.card === "string" ? JSON.parse(r.card) : r.card));
    }
    // TRAVA GERAL (André, 15/12/2026): nenhuma gravação (campo, responsável, comentário, etiqueta) em card fora da janela do Portal, qualquer que seja o passo.
    // Card em "Perdidos" também é intocável (André, 15/12/2026): quem está lá já é o fim, qualquer que seja a data de criação.
    const idsForaDaJanela = new Set(cards.filter(raw => !dentroDaJanelaPortal(raw) || /^perdidos/i.test(String(raw.current_phase && raw.current_phase.name || ""))).map(raw => String(raw.id)));
    const cardsInd = cards.filter(raw => !ehNaoIndustria(raw));   // passos de PCI/segmento/revenda/classe só olham card Indústria
    const barrar = id => { if (idsForaDaJanela.has(String(id))) throw new Error(`card ${id} fora da janela do Portal: o auditor não grava`); };
    for (const nome of ["updateCardField", "updateCardAssignees", "createComment"]) { const orig = d[nome]; if (typeof orig === "function") d[nome] = (id, ...resto) => { barrar(id); return orig(id, ...resto); }; }
    { const origFetch = d.pipefyFetch; d.pipefyFetch = (q, v, ...resto) => { if (/^\s*mutation/.test(String(q)) && v) barrar(v.id || v.card || v.cardId); return origFetch(q, v, ...resto); }; }
    const membros = indexarMembros(((await d.pipefyFetch(`query($id: ID!) { pipe(id: $id) { members { user { id name email } } } }`, { id: PIPE_ID })).pipe.members || []).map(m => m.user));
    await require("./influenciadores").carregarInfluenciadores({ pipefyFetch: d.pipefyFetch });   // lista automática (opções do Pipefy - cadastro - pessoas da Boxer)
    if (!d.classeDaNota) {
        const CN = require("./classePrecoNota.service");
        d.classeDaNota = async (cardId, uf) => { const it = await CN.itensDoCard(sequelize, cardId); return it.length ? CN.classePelaNota(it, uf, await CN.carregarTabela()) : { classe: null, semNota: true, motivo: "o card não tem nota do ZEN ligada" }; };
        d.classeDoValor = async args => CN.classePeloValor({ ...args, tab: await CN.carregarTabela() });
    }
    let _ctxMotor = null;
    d.contextoMotor = async () => (_ctxMotor = _ctxMotor || await d.motor.carregarContexto());
    d.papeis = new Map();
    try {
        const rows = await sequelize.query(`SELECT DISTINCT ON (regexp_replace(n.cnpj, '\\D', '', 'g')) regexp_replace(n.cnpj, '\\D', '', 'g') AS cnpj, u.role, n.revenda, n.representante AS rep, n."createdAt" AS em FROM "Negociacoes" n JOIN "Users" u ON u.id = n.user_id ORDER BY regexp_replace(n.cnpj, '\\D', '', 'g'), n."createdAt" DESC`, { type: QueryTypes.SELECT });
        d.papeis = new Map(rows.map(r => [r.cnpj, { papel: r.role, revenda: r.revenda, rep: r.rep, em: r.em }]));
    } catch (e) { /* sem o papel da negociação a origem cai em "boxer", e o motor ainda protege pela blindagem */ }

    let inseridas = new Set();
    if (aplicar) inseridas = new Set((await sequelize.query(`SELECT card_id FROM bmax_auditoria_correcoes WHERE tipo = 'etiqueta_add' AND depois = :e AND desfeito_em IS NULL`, { replacements: { e: ETIQUETA_INDUSTRIA.name }, type: QueryTypes.SELECT })).map(r => String(r.card_id)));
    else try { inseridas = new Set((await sequelize.query(`SELECT card_id FROM bmax_auditoria_correcoes WHERE tipo = 'etiqueta_add' AND depois = :e AND desfeito_em IS NULL`, { replacements: { e: ETIQUETA_INDUSTRIA.name }, type: QueryTypes.SELECT })).map(r => String(r.card_id))); } catch (e) { /* tabela ainda não existe */ }

    const registrar = async (c, tipo, campo, antes, depois, motivo) => {
        if (!aplicar) return;
        await sequelize.query(`INSERT INTO bmax_auditoria_correcoes (card_id, tipo, campo, antes, depois, motivo) VALUES (:c, :t, :campo, :a, :d, :m)`, { replacements: { c: c.id, t: tipo, campo, a: antes == null ? null : String(antes), d: depois == null ? null : String(depois), m: motivo }, type: QueryTypes.INSERT });
    };
    const feito = (c, texto, extra = {}) => (aplicar ? res.aplicadas : res.simuladas).push({ card: c.id, titulo: c.titulo, link: `https://app.pipefy.com/open-cards/${c.id}`, texto, ...extra });
    const duvida = (c, tipo, motivo) => res.duvidas.push({ card: c.id, titulo: c.titulo, link: `https://app.pipefy.com/open-cards/${c.id}`, tipo, motivo });

    let n = 0;
    for (let raw of cards) {
        if (!dentroDaJanelaPortal(raw)) continue;   // fora da janela do Portal: o laço nem olha (sem gastar cota nem gerar erro da trava)
        let c = estadoDoCard(raw, membros);
        const naoInd = ehNaoIndustria(raw);
        if (!FASES_ABERTAS.has(c.fase) && !(inseridas.has(c.id) && deveRemoverEtiquetaInserida(c, true))) continue;
        res.examinados++;
        if (n >= LIMITE_POR_RODADA) {
            // orçamento de ações no Pipefy (etiqueta/responsável/campo) esgotado nesta rodada —
            // mas a gravação em hub_leads_revenda é só Supabase, não consome essa cota. Sem isso,
            // um lead de revenda que caia depois da 40ª ação fica órfão PRA SEMPRE: a ordem dos
            // cards vem de um SELECT estável no cache, então ele nunca seria alcançado em rodada
            // nenhuma (achado em 04/12 com José Maria Nobre, Casa dos Parafusos e Oliveira Epis —
            // os 3 nunca apareceram nem em aplicadas/simuladas nem em dúvidas, em rodada alguma).
            if (c.interesse === "Revenda") {
                try { await require("./revendaLeads.service").rotearLeadRevenda(raw, c, d); }
                catch (e) { res.erros.push({ card: c.id, erro: "upsert hub_leads_revenda (orçamento do Pipefy esgotado): " + String(e.message || e).slice(0, 160) }); }
            }
            continue;
        }
        try {
            const comentarios = [];
            // 1) etiqueta: remover só a que o auditor pôs, se o card virou de outro funil
            if (deveRemoverEtiquetaInserida(c, inseridas.has(c.id))) {
                n++;
                if (aplicar) {
                    const vivo = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { labels { id name } } }`, { id: c.id })).card;
                    const ids = (vivo.labels || []).filter(l => String(l.id) !== ETIQUETA_INDUSTRIA.id).map(l => String(l.id));
                    await d.pipefyFetch(`mutation($id: ID!, $l: [ID]) { updateCard(input: { id: $id, label_ids: $l }) { card { id } } }`, { id: c.id, l: ids });
                    await sequelize.query(`UPDATE bmax_auditoria_correcoes SET desfeito_em = now() WHERE card_id = :c AND tipo = 'etiqueta_add' AND depois = :e AND desfeito_em IS NULL`, { replacements: { c: c.id, e: ETIQUETA_INDUSTRIA.name }, type: QueryTypes.UPDATE });
                    await d.createComment(c.id, `🤖 Auditor: tirei a etiqueta "${ETIQUETA_INDUSTRIA.name}" que eu mesmo tinha colocado, porque o card passou a ser de outro funil. As demais etiquetas ficaram como estavam.`);
                }
                feito(c, `removeria/removeu a etiqueta "${ETIQUETA_INDUSTRIA.name}" que ele próprio inseriu (card passou a ter outro funil)`);
                continue;
            }
            if (!FASES_ABERTAS.has(c.fase)) continue;

            // 1b) CNPJ VAZIO/INCOMPLETO (André, 18/12/2026): se as notas, a aplicação, o histórico ou os comentários trazem UM único CNPJ válido (dígito verificador certo),
            // grava no campo. Mais de um = dúvida (não adivinha). Card com a Cristina e lead "RD: Revenda" fora de Lead/Em contato nunca são mexidos. Com o CNPJ, o resto
            // (CEP, cidade, estado, PCI) segue o fluxo normal já nesta rodada.
            if (cnpjPodeSerPorTexto(c, campoDoCard(raw, "cnpj"))) {
                const psC = Pistas.extrairPistas([campoDoCard(raw, "notas"), campoDoCard(raw, "aplica_o"), campoDoCard(raw, "hist_rico_da_conversa"), Pistas.textoDosComentarios(await comentariosDe(c.id, d))]);
                const pcn = planejarCnpjPorTexto(psC);
                if (pcn && pcn.acao === "duvida") duvida(c, "cnpj", pcn.motivo);
                else if (pcn && pcn.acao === "gravar") {
                    const cnpjNovo = pcn.cnpj;
                    let gravouCnpj = !aplicar;
                    if (aplicar) {
                        const vivoC = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: c.id })).card;
                        if (vivoC && String(campoDoCard(vivoC, "cnpj")).replace(/\D/g, "").length !== 14) {   // o cache pode estar defasado: só grava se continua vazio/incompleto
                            await d.updateCardField(c.id, "cnpj", cnpjNovo);
                            await registrar(c, "campo", "cnpj", campoDoCard(raw, "cnpj") || null, cnpjNovo, "único CNPJ válido escrito nas notas/comentários do card");
                            comentarios.push(`CNPJ preenchido: ${cnpjNovo} (único CNPJ válido escrito nas notas/comentários deste card).`);
                            gravouCnpj = true;
                        }
                    }
                    if (gravouCnpj) {
                        n++; feito(c, `${aplicar ? "preencheu" : "preencheria"} o CNPJ ${cnpjNovo} (único CNPJ válido nas notas/comentários)`);
                        raw = { ...raw, fields: [...(raw.fields || []).filter(f => !(f.field && f.field.id === "cnpj")), { name: "CNPJ", value: cnpjNovo, field: { id: "cnpj" } }] };
                        c = estadoDoCard(raw, membros);
                    }
                }
            }

            // 2) etiqueta: acrescentar RD: Indústria (ou RD: Revenda, para quem quer ser revendedor)
            let pe = planejarEtiqueta(c);
            // card sem etiqueta e sem PCI: o Motor lê máquina de interesse + CNPJ/CEP; com confiança alta ele define o PCI e, com ele, a etiqueta da Indústria
            let pciViaMotor = false;
            if (pe.acao === "duvida" && !A.pciKey(c.pci) && !(c.etiquetas || []).length) {
                const an = await analisarSeguro(raw, d);
                const plano = planejarPci({ pciCard: c.pci, analise: an });
                if (plano) { pe = { acao: "adicionar", etiqueta: ETIQUETA_INDUSTRIA, motivo: `o Motor PCI classificou o card como ${plano.para} com confiança alta (máquina de interesse e localização pelo CNPJ/CEP)` }; pciViaMotor = true; }
            }
            if (pe.acao === "duvida") duvida(c, "etiqueta", pe.motivo);
            // c.interesse === "Revenda" cobre as rodadas seguintes à que acrescentou a etiqueta
            // "RD: Revenda" (ali pe.acao já volta "nada" porque a etiqueta está em OUTROS_FUNIS,
            // então sem isso o roteamento por representante só rodava na primeira vez que o
            // auditor via o card, e todo lead de revenda caía na lógica genérica depois — o
            // campo "representante" e o upsert em hub_leads_revenda nunca se repetiam)
            // Lead de revenda vindo da migração (etiqueta "RD: Revenda" e Interesse vazio) ainda não trabalhado (Lead / Em contato): marca Interesse = Revenda
            // para entrar no roteamento (representante + Hub). Card com a Cristina nunca é mexido (André, 14/12/2026); Negociação/Representantes (já com a revenda) também não.
            if (!c.interesse && (c.etiquetas || []).includes("RD: Revenda") && ["Lead", "Em contato"].includes(c.fase)
                && ![...(c.header || []), ...(c.form || [])].some(e => String(e).toLowerCase() === EMAIL_CRISTINA)) {
                n++;
                if (aplicar) {
                    await d.updateCardField(c.id, "interesse_compra_ou_revenda", "Revenda");
                    await registrar(c, "campo", "interesse_compra_ou_revenda", "", "Revenda", 'card com a etiqueta "RD: Revenda" e Interesse vazio');
                    comentarios.push('Interesse preenchido: Revenda (o card tem a etiqueta "RD: Revenda" e o campo estava vazio).');
                }
                feito(c, `${aplicar ? "preencheu" : "preencheria"} Interesse = Revenda (etiqueta "RD: Revenda" com o campo vazio)`);
                c.interesse = "Revenda";
            }            const revendaNova = c.interesse === "Revenda" || (pe.acao === "adicionar" && pe.etiqueta.name === ETIQUETA_REVENDA.name);
            if (pe.acao === "adicionar") {
                let gravou = !aplicar;   // em modo ligado só conta/relata se de fato gravou (o cache pode estar defasado e o card já ter a etiqueta)
                if (aplicar) {
                    const idEtq = pe.etiqueta.id || await idDaEtiqueta(d, pe.etiqueta.name);
                    const vivo = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { labels { id name } current_phase { name } } }`, { id: c.id })).card;
                    if (vivo && vivo.current_phase && FASES_ABERTAS.has(vivo.current_phase.name) && !(vivo.labels || []).some(l => String(l.id) === idEtq)) {
                        const ids = [...new Set([...(vivo.labels || []).map(l => String(l.id)), idEtq])];   // acrescenta, preservando as demais
                        await d.pipefyFetch(`mutation($id: ID!, $l: [ID]) { updateCard(input: { id: $id, label_ids: $l }) { card { id } } }`, { id: c.id, l: ids });
                        await registrar(c, "etiqueta_add", "etiqueta", null, pe.etiqueta.name, pe.motivo);
                        comentarios.push(`Etiqueta "${pe.etiqueta.name}" acrescentada (${pe.motivo}). As outras etiquetas não foram alteradas.`);
                        gravou = true;
                    }
                }
                if (gravou) { n++; feito(c, `${aplicar ? "acrescentou" : "acrescentaria"} a etiqueta "${pe.etiqueta.name}": ${pe.motivo}`); }
            }

            // 3) responsável nos DOIS campos, validando o PCI com o motor antes
            const consistente = c.header.length === 1 && c.form.length === 1 && c.header[0] === c.form[0];
            const ehPci12 = /^PCI12A?$/.test(A.pciKey(c.pci));
            const ehAndre = consistente && c.header[0] === EMAIL_ANDRE;
            // campos iguais e coerentes: nada a fazer (PCI 12/12A com outra pessoa é a única exceção: regra firme do projeto)
            const pciErrado = r => !!A.pciIncompativelComProduto({ pci: estadoDoCard(r, membros).pci, segmento: estadoDoCard(r, membros).segmento, maquina: campoDoCard(r, "m_quina_de_interesse") });   // PCI de outro produto: o Motor revalida
            // revendaNova sempre reavalia (nunca "ja esta consistente, pode pular"): o card pode
            // estar consistentemente com a pessoa ERRADA (ex.: Cristina travada de uma rodada
            // antiga, quando devia ser o representante externo do mapa IBGE) -- so quem decide
            // se esta certo e planejarResponsavel comparando com v.esperado, nao esse atalho.
            let precisaResp = pciErrado(raw) || pciViaMotor || (revendaNova ? true : !(consistente && !(ehPci12 && !ehAndre)));
            // card de revenda criado pelo Portal antes da correção dos campos: falta Segmento e/ou Estado
            // card que nasceu de uma Nova Negociação do Portal (últimos 60 dias) também deve estar completo, qualquer que seja o PCI
            const _neg = d.papeis.get(String(campoDoCard(raw, "cnpj")).replace(/\D/g, ""));
            const recente = !!(_neg && _neg.em && Date.now() - new Date(_neg.em) <= 60 * 86400000 && Math.abs(new Date(raw.created_at) - new Date(_neg.em)) <= 3 * 86400000);
            const ehDeRevenda = c.etiquetas.includes("RD: BMAX") || /^PCI1[3-6]$/.test(A.pciKey(c.pci)) || recente;
            let precisaCampos = (ehDeRevenda && (!c.segmento || !c.estado)) || !c.cep || !c.estado || !c.cidade;
            // PRODUTO PROVÁVEL (André, 17/12/2026): DESACOPLADO do passo de Segmento/Estado acima — esse só vale pra card de revenda incompleto,
            // mas "Produtos" vazio pode acontecer em QUALQUER card aberto (industrial ou não), inclusive um que já tem Segmento/Estado/CEP certos
            // (caso real: "Simone Cristiani Passos", 1490090485 — Segmento "Máquinas" já preenchido, Produtos vazio). Só olha card industrial
            // (naoInd é filtrado de novo mais abaixo, na aplicação, mas calcular aqui já evita trabalho à toa pra card de revenda/BMAX).
            let precisaProduto = !naoInd && !campoDoCard(raw, "produtos").trim();
            // o cache do Portal pode estar defasado: antes de gravar, relê o card ao vivo e refaz a conta (evita regravar e comentar em dobro)
            if (aplicar && (precisaResp || precisaCampos || precisaProduto)) {
                const vivo = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { id title created_at current_phase { name } labels { id name } assignees { id name email } fields { name value field { id } } } }`, { id: c.id })).card;
                if (vivo) {
                    raw = vivo; c = estadoDoCard(vivo, membros);
                    precisaResp = pciErrado(vivo) || pciViaMotor || (revendaNova ? true : !(c.header.length === 1 && c.form.length === 1 && c.header[0] === c.form[0] && !(/^PCI12A?$/.test(A.pciKey(c.pci)) && c.header[0] !== EMAIL_ANDRE)));
                    if (pciViaMotor && A.pciKey(c.pci)) pciViaMotor = false, precisaResp = revendaNova ? precisaResp : !(c.header.length === 1 && c.form.length === 1 && c.header[0] === c.form[0]);
                    precisaCampos = (ehDeRevenda && (!c.segmento || !c.estado)) || !c.cep || !c.estado || !c.cidade;
                    precisaProduto = !naoInd && !campoDoCard(vivo, "produtos").trim();
                }
            }
            if (naoInd) { if (!revendaNova) precisaResp = false; precisaCampos = !c.cep || !c.estado || !c.cidade; precisaProduto = false; }   // RD: Revenda/BMAX: só roteamento de revenda e dados básicos (sem PCI/segmento/produto)
            if (!precisaResp && !precisaCampos && !precisaProduto) { if (comentarios.length && aplicar) await d.createComment(c.id, "🤖 Auditor: " + comentarios.join(" ")); continue; }
            if (precisaResp) {
                const v = revendaNova
                    ? await require("./revendaLeads.service").rotearLeadRevenda(raw, c, d, aplicar)
                    : await validarComMotor(raw, c, d);
                // CNPJ já é cliente Boxer ativo: já foi (ou seria) resolvido inteiramente
                // no Pipefy por rotearLeadRevenda (representante + comentário + Perdidos)
                // -- nunca passa por planejarResponsavel (não tem "responsável a definir",
                // o card está saindo do funil) nem é tratado como lead novo (André, 21/12/2026).
                if (v.jaEhClientePerdido) {
                    n++;
                    feito(c, `${aplicar ? "identificou" : "identificaria"} que o CNPJ já é cliente Boxer ativo (atendido por ${v.jaClienteRep}) e ${aplicar ? "moveu" : "moveria"} o card para Perdidos, sem passar pelo Hub`);
                    if (aplicar) await registrar(c, "lead_revenda_ja_cliente", "fase", c.fase, "Perdidos", `CNPJ já é cliente ativo, atendido por ${v.jaClienteRep}`);
                    continue;
                }
                if (v.erro) { res.erros.push({ card: c.id, erro: "motor: " + v.erro }); }
                if (v.pciPlano) {
                    n++;
                    if (aplicar) { await d.updateCardField(c.id, "perfil_pci", v.pciPlano.para); await registrar(c, "pci", "perfil_pci", v.pciPlano.de, v.pciPlano.para, "motor PCI com confiança alta"); }
                    comentarios.push(`PCI corrigido de ${v.pciPlano.de || "(vazio)"} para ${v.pciPlano.para}: o Motor PCI classificou com confiança alta.`);
                    feito(c, `${aplicar ? "corrigiu" : "corrigiria"} o PCI de ${v.pciPlano.de || "(vazio)"} para ${v.pciPlano.para} (motor, confiança alta)`);
                }
                const pr = planejarResponsavel({ header: c.header, form: c.form, esperado: v.esperado });
                if (pr.acao === "duvida") duvida(c, "responsavel", pr.motivo + (v.motivoSemEsperado ? ` (${v.motivoSemEsperado})` : "") + (v.erro ? ` (motor indisponível: ${v.erro})` : ""));
                if (pr.acao === "definir" || pr.acao === "copiar") {
                    const membro = membros.get(pr.para);
                    if (!membro) { duvida(c, "responsavel", `${pr.para} não é membro do pipe`); }
                    else {
                        n++;
                        if (aplicar) {
                            await d.updateCardAssignees(c.id, [membro.id]);
                            await d.updateCardField(c.id, "respons_vel", [membro.id]);
                            await registrar(c, "responsavel", "cabecalho+formulario", `${c.header.join(",") || "(vazio)"} | ${c.form.join(",") || "(vazio)"}`, membro.email, pr.motivo);
                            comentarios.push(`Responsável gravado nos dois campos: ${membro.name} (${pr.motivo}).`);
                            // Lead de revenda com representante externo: grava o nome no campo "representante" do card
                            if (v.representantePipefy && !campoDoCard(raw, "representante").trim()) {
                                try { await d.updateCardField(c.id, "representante", v.representantePipefy); comentarios.push(`Representante definido: ${v.representantePipefy}.`); } catch {}
                            }
                        }
                        feito(c, `${aplicar ? "gravou" : "gravaria"} o responsável ${membro.name} nos dois campos: ${pr.motivo}`);
                    }
                }
            }

            // 4) Segmento e Estado que faltam em card de revenda (o Motor identifica o produto pela máquina e a UF pelo CNPJ/CEP);
            // também entra aqui só por causa de "Produtos" vazio (precisaProduto), mesmo sem precisar de Segmento/Estado/CEP.
            if (precisaCampos || precisaProduto) {
                const analise = await analisarSeguro(raw, d);
                if (!analise) { res.erros.push({ card: c.id, erro: "motor indisponível para completar Segmento/Estado/Produto" }); }
                else {
                    if (!d._opcoes) { const r = await d.pipefyFetch(`query($id: ID!) { pipe(id: $id) { start_form_fields { id options } } }`, { id: PIPE_ID }); const f = id => ((r.pipe.start_form_fields.find(x => x.id === id) || {}).options) || []; d._opcoes = { segmento: f("segmento_de_produto"), estado: f("estado") }; }
                    let cepInfo = null;
                    let mc = !c.cep && /\bcep\D{0,3}(\d{5})\D?(\d{3})\b/i.exec(c.cidade || "");
                    // CEP escrito nas Notas, Aplicação, Histórico da conversa ou comentários: só vale se for único (dois CEPs = dúvida, não adivinha)
                    let cepTexto = null;
                    if (!c.cep && !mc) {
                        const ps = Pistas.extrairPistas([campoDoCard(raw, "notas"), campoDoCard(raw, "aplica_o"), campoDoCard(raw, "hist_rico_da_conversa"), Pistas.textoDosComentarios(await comentariosDe(c.id, d))]);
                        if (ps.ceps.length === 1) { cepTexto = ps.ceps[0]; mc = [null, cepTexto.slice(0, 5), cepTexto.slice(5)]; }
                        else if (ps.ceps.length > 1) duvida(c, "cep", `há ${ps.ceps.length} CEPs diferentes nas notas/comentários (${ps.ceps.join(", ")}); defina qual é o do cliente`);
                    }
                    if (mc) { try { d._cacheMotor = d._cacheMotor || { cache: { cep: new Map(), cnpj: new Map() } }; const ri = await d.motor.consultarCep(mc[1] + mc[2], d._cacheMotor); if (ri && ri.existe) cepInfo = { cidade: ri.cidade || ri.localidade || null }; } catch (e) { cepInfo = null; } }
                    const campos = planejarCampos({ c, analise, opcoes: d._opcoes, cepInfo, soCep: !(ehDeRevenda || naoInd), cepTexto });
                    // PRODUTO PROVÁVEL (André, 17/12/2026, desacoplado do Segmento): roda em QUALQUER card aberto industrial com "Produtos" vazio,
                    // tenha ou não falta de Segmento/Estado/CEP (ver precisaProduto acima).
                    if (precisaProduto) {
                        const psProd = Pistas.extrairPistas([campoDoCard(raw, "notas"), campoDoCard(raw, "aplica_o"), campoDoCard(raw, "hist_rico_da_conversa"), campoDoCard(raw, "produto_recomendado"), Pistas.textoDosComentarios(await comentariosDe(c.id, d))]);
                        const valorProd = await produtoProvavelPelaAnalise(analise, psProd.modelos, d._opcoes.segmento, psProd.processos);
                        if (valorProd) campos.push({ campo: "produtos", rotulo: "Produtos", de: null, para: valorProd });
                    }
                    for (const x of campos.filter(x => !naoInd || !["segmento_de_produto", "perfil_pci", "revenda_loja", "produtos"].includes(x.campo))) {
                        n++;
                        if (aplicar) { await d.updateCardField(c.id, x.campo, x.para); await registrar(c, "campo", x.campo, x.de, x.para, "completado pelo Motor a partir da máquina/CNPJ"); comentarios.push(`${x.rotulo} preenchido: ${x.para} (${x.origem || "identificado pelo Motor a partir da máquina de interesse/CNPJ"}).`); }
                        feito(c, `${aplicar ? "preencheu" : "preencheria"} ${x.rotulo}: ${x.para}`);
                    }
                }
            }
            if (aplicar && comentarios.length) await d.createComment(c.id, "🤖 Auditor: " + comentarios.join(" "));
        } catch (e) {
            res.erros.push({ card: c.id, erro: String(e.message || e).slice(0, 200) });
            logger.warn({ message: "Auditor: correção falhou em um card", cardId: c.id, error: e.message });
        }
    }
    // 5) Cards VENDIDOS a partir de 03/12/2026: corrige o que tem certeza e alerta o resto. O legado não é tocado.
    try { res.acessoriosAbertos = await verificarAcessoriosAbertos(cardsInd, d, { aplicar, registrar, feito }); }
    catch (e) { res.erros.push({ card: "-", erro: "consumível em PCI de máquina (abertos): " + String(e.message || e).slice(0, 160) }); }
    try { res.revendaRep = await verificarRevendaRepAbertos(cardsInd, d, { aplicar, registrar, feito, duvida }); }
    catch (e) { res.erros.push({ card: "-", erro: "coerência revenda/representante dos abertos: " + String(e.message || e).slice(0, 160) }); }
    try { res.vendidos = await verificarVendidos(cards, d, { aplicar, registrar, feito }); for (const x of res.vendidos.alertas) res.duvidas.push(x); }
    catch (e) { res.erros.push({ card: "-", erro: "conferência dos vendidos: " + String(e.message || e).slice(0, 160) }); }
    try { res.geoVendas = await completarEstadoCidadeVendas(cards, d, { aplicar, registrar, feito }); }
    catch (e) { res.erros.push({ card: "-", erro: "Estado/Cidade das vendas: " + String(e.message || e).slice(0, 160) }); }
    try { res.correcoesNota = await corrigirPelaNotaDoZen(cards, d, { aplicar, registrar, feito, sequelize }); }
    catch (e) { res.erros.push({ card: "-", erro: "correção pela nota do ZEN: " + String(e.message || e).slice(0, 160) }); }
    try { res.nfComentadas = await comentarNfLigadas(cards, d, { aplicar, registrar, feito, sequelize }); }
    catch (e) { res.erros.push({ card: "-", erro: "comentário da NF ligada: " + String(e.message || e).slice(0, 160) }); }
    try { res.vendasRevenda = await completarVendasRevenda(cards, d, { aplicar, registrar, feito, duvida }); }
    catch (e) { res.erros.push({ card: "-", erro: "vendas de revenda: " + String(e.message || e).slice(0, 160) }); }

    // 5a) Dois campos de CEP sempre preenchidos (cards abertos e vendidos): cada rodada trata até MAX_ESPELHO_CEP_POR_RODADA, em rodízio
    try {
        const alvos = cards.map(raw => ({ raw, p: planejarEspelhoCep(raw) })).filter(x => x.p && dentroDaJanelaPortal(x.raw) && (FASES_ABERTAS.has(x.raw.current_phase && x.raw.current_phase.name) || ehFaseVendida(x.raw.current_phase && x.raw.current_phase.name)));
        res.espelhoCep = { pendentes: alvos.length, feitos: 0 };
        for (const { raw, p } of girar(alvos, rodizioInicio(alvos.length, MAX_ESPELHO_CEP_POR_RODADA)).slice(0, MAX_ESPELHO_CEP_POR_RODADA)) {
            const c = { id: String(raw.id), titulo: raw.title || "" };
            if (aplicar) {
                const vivo = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: c.id })).card;   // o cache pode estar defasado
                const p2 = vivo && planejarEspelhoCep(vivo);
                if (!p2 || p2.campo !== p.campo) continue;
                await d.updateCardField(c.id, p2.campo, p2.para);
                await registrar(c, "campo", p2.campo, "", p2.para, "os dois campos de CEP devem ficar preenchidos");
                res.espelhoCep.feitos++;
            }
            feito(c, `${aplicar ? "preencheu" : "preencheria"} ${p.rotulo}: ${p.para} (cópia do outro campo de CEP)`);
        }
    } catch (e) { res.erros.push({ card: "-", erro: "espelho dos dois CEPs: " + String(e.message || e).slice(0, 160) }); }
    // 5a2) Segmento "Não se aplica" com PCI vazio em card aberto: "Sem PCI"
    try {
        const alvosP = cardsInd.map(raw => ({ raw, p: planejarSemPciPorSegmento(raw) })).filter(x => x.p).slice(0, MAX_SEM_PCI_POR_RODADA);
        for (const { raw, p } of alvosP) {
            const c = { id: String(raw.id), titulo: raw.title || "" };
            if (aplicar) {
                const vivo = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { fields { value field { id } } } }`, { id: c.id })).card;
                if (!vivo || campoDoCard(vivo, "perfil_pci").trim() || semAcento(campoDoCard(vivo, "segmento_de_produto")).trim() !== "nao se aplica") continue;
                await d.updateCardField(c.id, "perfil_pci", "Sem PCI");
                await registrar(c, "pci", "perfil_pci", "", "Sem PCI", 'segmento "Não se aplica" com PCI vazio');
                await d.createComment(c.id, '🤖 Auditor: PCI preenchido: Sem PCI (o segmento do card é "Não se aplica" e o PCI estava vazio).');
            }
            feito(c, `${aplicar ? "preencheu" : "preencheria"} PCI "Sem PCI" (segmento "Não se aplica" com PCI vazio)`);
        }
    } catch (e) { res.erros.push({ card: "-", erro: 'Sem PCI pelo segmento "Não se aplica": ' + String(e.message || e).slice(0, 160) }); }
    // 5c) RD: BMAX: representante da negociação do Portal ou do Motor; funil duplo vira Indústria (André, 15/12/2026)
    try { res.repBmax = await verificarRepresentanteBmax(cards, d, { aplicar, registrar, feito, duvida }); }
    catch (e) { res.erros.push({ card: "-", erro: "representante dos cards RD: BMAX: " + String(e.message || e).slice(0, 160) }); }
    try { res.funilDuplo = await limparFunilDuplo(cards, d, { aplicar, registrar, feito }); }
    catch (e) { res.erros.push({ card: "-", erro: "funil duplo: " + String(e.message || e).slice(0, 160) }); }
    // 5b) Mesmo CNPJ com 2+ cards ABERTOS de venda (Indústria/BMAX): alerta, nunca mexe (caso Companhia Brasileira, 14/12/2026). Lead de revenda fica de fora.
    try { for (const g of planejarDuplicidadeCnpj(cards)) res.duvidas.push(g); }
    catch (e) { res.erros.push({ card: "-", erro: "conferência de CNPJ duplicado: " + String(e.message || e).slice(0, 160) }); }
    // 6) Nova Negociação dos últimos 60 dias sem card no CRM: nada a completar sozinho, então avisa
    try {
        const nomeNorm = t => semAcento(String(t || "")).replace(/[^a-z0-9]/g, "");
        const doCard = new Set(cards.map(r => String(campoDoCard(r, "cnpj")).replace(/\D/g, "")).filter(Boolean));
        const nomesCard = new Set(cards.map(r => nomeNorm(r.title)).filter(Boolean));   // card migrado sem CNPJ preenchido: casa pelo nome
        const negs = await sequelize.query(`SELECT regexp_replace(n.cnpj, '\D', '', 'g') AS cnpj, n.nome, n.revenda, n.representante AS rep, n."createdAt" AS em FROM "Negociacoes" n WHERE n."createdAt" >= now() - interval '60 days' AND COALESCE(n.status, 'Ativa') = 'Ativa' ORDER BY n."createdAt" DESC`, { type: QueryTypes.SELECT });
        const vistos = new Set();
        for (const g of negs) {
            if (!g.cnpj || vistos.has(g.cnpj) || doCard.has(g.cnpj) || nomesCard.has(nomeNorm(g.nome))) continue;
            vistos.add(g.cnpj);
            res.duvidas.push({ card: g.cnpj, titulo: g.nome, link: "", tipo: "negociacao_sem_card", motivo: `a Nova Negociação de ${g.nome} (CNPJ ${g.cnpj}${g.revenda ? ", revenda " + g.revenda : ""}, ${new Date(g.em).toLocaleDateString("pt-BR")}) não tem card no CRM` });
        }
    } catch (e) { res.erros.push({ card: "-", erro: "conferência negociação x card: " + String(e.message || e).slice(0, 160) }); }
    // responsável de cada dúvida lido do próprio card (topo ou formulário): o card de consumível/RD: BMAX não está na lista do Portal e saía "sem responsável"
    const respDoRaw = new Map(cards.map(raw => [String(raw.id), (((raw.assignees || [])[0] || {}).name || campoDoCard(raw, "respons_vel")).replace(/^\[\s*"?|"?\s*\]$/g, "").trim()]));
    for (const x of res.duvidas) if (!x.responsavel && respDoRaw.get(String(x.card))) x.responsavel = respDoRaw.get(String(x.card));
    res.limitado = n >= LIMITE_POR_RODADA;
    return res;
}

module.exports = {
    segmentoPelaAnalise, produtoProvavelPelaAnalise, planejarSemPciPorSegmento, planejarEspelhoCep, planejarDuplicidadeCnpj, planejarRevendaRep, verificarAcessoriosAbertos, rodizioInicio, girar, porqueNaoPreencheu, maquinaDosTextos,
    rodar, responsavelDosComentarios, caminhoDosComentarios, planejarCampos, ETIQUETA_REVENDA, modoAtual, planejarEtiqueta, planejarPci, planejarResponsavel, deveRemoverEtiquetaInserida, nomesDoCampoResponsavel, indexarMembros, estadoDoCard,
    planejarCorrecaoPelaNota, corrigirPelaNotaDoZen, planejarRevisaoVenda, ehPlaceholder, completarEstadoCidadeVendas, completarVendasRevenda, comentarNfLigadas, textoComentarioNf, cnpjPodeSerPorTexto, planejarCnpjPorTexto, ETIQUETA_INDUSTRIA, FASES_ABERTAS, dentroDaJanelaPortal, tipoFunil, ehNaoIndustria, verificarRepresentanteBmax, limparFunilDuplo, LIMITE_POR_RODADA, verificarVendidos, ehFaseVendida, valorDosProdutos,
};
