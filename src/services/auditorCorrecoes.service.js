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

const PIPE_ID = "307242360";
const PIPE_NOME = "CRM BOXER SOLDAS";
const FASES_ABERTAS = new Set(["Lead", "Em contato", "Negociação", "Demonstração"]);
const ETIQUETA_INDUSTRIA = { id: "318205346", name: "RD: Indústria" };
const OUTROS_FUNIS = ["RD: SDR", "RD: Revenda", "RD: BMAX"];
const ORIGEM_SDR_IA = ["Qualificado", "Via IA (WhatsApp)"];
const LIMITE_POR_RODADA = 40;
const EMAIL_ANDRE = "andre.coelho@boxersoldas.com.br";

const modoAtual = (env = process.env) => (String(env.AUDITOR_CORRECOES || "simulacao").trim().toLowerCase() === "ligado" ? "ligado" : "simulacao");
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
        id: String(card.id), titulo: card.title || "", fase: card.current_phase && card.current_phase.name, etiquetas: (card.labels || []).map(l => l.name),
        pci: campoDoCard(card, "perfil_pci"), header, form,
    };
}

// ─── Regras puras (testadas sem banco nem Pipefy) ─────────────────────────────────────────────────────────

// ETIQUETAS. Devolve { acao: "nada"|"adicionar"|"duvida", etiqueta, motivo }.
function planejarEtiqueta(c) {
    if (!FASES_ABERTAS.has(c.fase)) return { acao: "nada" };                       // vendido/perdido: não mexe (entraria na comissão)
    const et = c.etiquetas || [];
    if (et.includes(ETIQUETA_INDUSTRIA.name)) return { acao: "nada" };
    if (et.some(e => OUTROS_FUNIS.includes(e))) return { acao: "nada" };            // já tem funil definido (SDR, Revenda, BMAX): não é da Indústria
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
function planejarPci({ pciCard, analise }) {
    const r = analise && analise.resultado;
    if (!r || r.estado !== "definido" || r.confianca !== "alta" || !analise.origem || analise.origem.origem !== "boxer") return null;
    if (!(r.codigo >= 1 && r.codigo <= 11)) return null;
    const k = A.pciKey(pciCard);
    if (k === `PCI${r.codigo}`) return null;
    if (k && !/^PCI([1-9]|1[01])$/.test(k)) return null;
    return { de: pciCard || null, para: `PCI ${r.codigo}`, codigo: r.codigo };
}

// RESPONSÁVEL. header/form: e-mails (form pode ter "?nome" quando o nome não é de nenhum membro). esperado: { email, nome, firme, motivo } ou null.
// Devolve { acao: "nada"|"definir"|"copiar"|"duvida", para (e-mail), motivo }.
function planejarResponsavel({ header, form, esperado }) {
    const iguais = header.length === 1 && form.length === 1 && header[0] === form[0];
    if (esperado) {
        if (iguais && header[0] === esperado.email) return { acao: "nada" };
        if (iguais && !esperado.firme) return { acao: "duvida", motivo: `os dois campos concordam (${header[0]}), mas o motor indica ${esperado.nome} (${esperado.motivo}); pode ter sido troca manual, então não alterei` };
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

function emailDoResponsavel(nome) { return require("./motorPciRunner.service").emailDoResponsavel(nome); }

// O que o motor diz para o card: { pciPlano, esperado, erro }
async function validarComMotor(cardRaw, estado, d) {
    const k = A.pciKey(estado.pci);
    // PCI 12 e 12A: regra firme do projeto (André), sem depender de geografia
    if (k === "PCI12" || k === "PCI12A") return { pciPlano: null, esperado: { email: EMAIL_ANDRE, nome: "André Coelho", firme: true, motivo: `${estado.pci}: o André acompanha (regra do projeto)` } };
    if (/^PCI1[3-6]$/.test(k) || k === "PCIX") return { pciPlano: null, esperado: null };
    try {
        const ctx = await d.contextoMotor();
        const cnpj = String(campoDoCard(cardRaw, "cnpj")).replace(/\D/g, "");
        const neg = d.papeis.get(cnpj) || {};
        const nasceu = !!(neg.em && Math.abs(new Date(cardRaw.created_at) - new Date(neg.em)) <= 3 * 86400000);
        const blindagem = await d.blindagem(cnpj, cardRaw.id).catch(() => null);
        const analise = await d.motor.analisarCard(cardRaw, ctx, { negociacaoPapel: nasceu ? neg.papel || null : null, negociacaoRevenda: nasceu ? neg.revenda || null : null, blindagem });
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

async function rodar({ modo = modoAtual(), deps = {} } = {}) {
    const sequelize = (deps.sequelize || require("../database").sequelize);
    const P = require("./pipefy.service");
    const d = {
        pipefyFetch: P.pipefyFetch, updateCardField: P.updateCardField, updateCardAssignees: P.updateCardAssignees, createComment: P.createComment,
        motor: require("./motorPciDados.service"), blindagem: (cnpj, id) => require("./motorPciBlindagem.service").verificar(sequelize, cnpj, id), ...deps,
    };
    const res = { modo, aplicadas: [], simuladas: [], duvidas: [], erros: [], examinados: 0 };
    const aplicar = modo === "ligado";
    if (aplicar) await garantirTabela(sequelize);

    // cards do pipe (cache do Portal, já atualizado pela leitura do próprio auditor) e membros
    try { await require("./rd.leads.service").fetchAllDealsFromRD(); } catch (e) { /* segue com o que há no cache */ }
    const linhas = await sequelize.query(`SELECT card FROM bmax_pipefy_cache_cards WHERE pipe = :p`, { replacements: { p: PIPE_NOME }, type: QueryTypes.SELECT });
    const cards = linhas.map(r => (typeof r.card === "string" ? JSON.parse(r.card) : r.card));
    const membros = indexarMembros(((await d.pipefyFetch(`query($id: ID!) { pipe(id: $id) { members { user { id name email } } } }`, { id: PIPE_ID })).pipe.members || []).map(m => m.user));
    let _ctxMotor = null;
    d.contextoMotor = async () => (_ctxMotor = _ctxMotor || await d.motor.carregarContexto());
    d.papeis = new Map();
    try {
        const rows = await sequelize.query(`SELECT DISTINCT ON (regexp_replace(n.cnpj, '\\D', '', 'g')) regexp_replace(n.cnpj, '\\D', '', 'g') AS cnpj, u.role, n.revenda, n."createdAt" AS em FROM "Negociacoes" n JOIN "Users" u ON u.id = n.user_id ORDER BY regexp_replace(n.cnpj, '\\D', '', 'g'), n."createdAt" DESC`, { type: QueryTypes.SELECT });
        d.papeis = new Map(rows.map(r => [r.cnpj, { papel: r.role, revenda: r.revenda, em: r.em }]));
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
    for (const raw of cards) {
        const c = estadoDoCard(raw, membros);
        if (!FASES_ABERTAS.has(c.fase) && !(inseridas.has(c.id) && deveRemoverEtiquetaInserida(c, true))) continue;
        res.examinados++;
        if (n >= LIMITE_POR_RODADA) break;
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

            // 2) etiqueta: acrescentar RD: Indústria
            const pe = planejarEtiqueta(c);
            if (pe.acao === "duvida") duvida(c, "etiqueta", pe.motivo);
            if (pe.acao === "adicionar") {
                n++;
                if (aplicar) {
                    const vivo = (await d.pipefyFetch(`query($id: ID!) { card(id: $id) { labels { id name } current_phase { name } } }`, { id: c.id })).card;
                    if (vivo && vivo.current_phase && FASES_ABERTAS.has(vivo.current_phase.name) && !(vivo.labels || []).some(l => String(l.id) === ETIQUETA_INDUSTRIA.id)) {
                        const ids = [...new Set([...(vivo.labels || []).map(l => String(l.id)), ETIQUETA_INDUSTRIA.id])];   // acrescenta, preservando as demais
                        await d.pipefyFetch(`mutation($id: ID!, $l: [ID]) { updateCard(input: { id: $id, label_ids: $l }) { card { id } } }`, { id: c.id, l: ids });
                        await registrar(c, "etiqueta_add", "etiqueta", null, ETIQUETA_INDUSTRIA.name, pe.motivo);
                        comentarios.push(`Etiqueta "${ETIQUETA_INDUSTRIA.name}" acrescentada (${pe.motivo}). As outras etiquetas não foram alteradas.`);
                    }
                }
                feito(c, `${aplicar ? "acrescentou" : "acrescentaria"} a etiqueta "${ETIQUETA_INDUSTRIA.name}": ${pe.motivo}`);
            }

            // 3) responsável nos DOIS campos, validando o PCI com o motor antes
            const consistente = c.header.length === 1 && c.form.length === 1 && c.header[0] === c.form[0];
            const ehPci12 = /^PCI12A?$/.test(A.pciKey(c.pci));
            const ehAndre = consistente && c.header[0] === EMAIL_ANDRE;
            // campos iguais e coerentes: nada a fazer (PCI 12/12A com outra pessoa é a única exceção: regra firme do projeto)
            if (consistente && !(ehPci12 && !ehAndre)) { if (comentarios.length && aplicar) await d.createComment(c.id, "🤖 Auditor: " + comentarios.join(" ")); continue; }
            const v = await validarComMotor(raw, c, d);
            if (v.erro) { res.erros.push({ card: c.id, erro: "motor: " + v.erro }); }
            let pciAtual = c.pci;
            if (v.pciPlano) {
                n++;
                if (aplicar) { await d.updateCardField(c.id, "perfil_pci", v.pciPlano.para); await registrar(c, "pci", "perfil_pci", v.pciPlano.de, v.pciPlano.para, "motor PCI com confiança alta"); }
                comentarios.push(`PCI corrigido de ${v.pciPlano.de || "(vazio)"} para ${v.pciPlano.para}: o Motor PCI classificou com confiança alta.`);
                feito(c, `${aplicar ? "corrigiu" : "corrigiria"} o PCI de ${v.pciPlano.de || "(vazio)"} para ${v.pciPlano.para} (motor, confiança alta)`);
                pciAtual = v.pciPlano.para;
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
                    }
                    feito(c, `${aplicar ? "gravou" : "gravaria"} o responsável ${membro.name} nos dois campos: ${pr.motivo}`);
                }
            }
            if (aplicar && comentarios.length) await d.createComment(c.id, "🤖 Auditor: " + comentarios.join(" "));
        } catch (e) {
            res.erros.push({ card: c.id, erro: String(e.message || e).slice(0, 200) });
            logger.warn({ message: "Auditor: correção falhou em um card", cardId: c.id, error: e.message });
        }
    }
    res.limitado = n >= LIMITE_POR_RODADA;
    return res;
}

module.exports = {
    rodar, modoAtual, planejarEtiqueta, planejarPci, planejarResponsavel, deveRemoverEtiquetaInserida, nomesDoCampoResponsavel, indexarMembros, estadoDoCard,
    ETIQUETA_INDUSTRIA, FASES_ABERTAS, LIMITE_POR_RODADA,
};
