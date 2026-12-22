// Roteamento de leads de revenda (Marketing → Pipefy → Representante certo)
// Chamado pelo auditor quando interesse = "Revenda" (revendaNova).
// Consulta a planilha de áreas via Motor PCI para decidir:
//   - "Interno - Cris"  → Cristina como responsável (comportamento original)
//   - Representante     → André como responsável + campo Representante + upsert hub_leads_revenda
//   - Cidade desconhecida → dúvida (alerta para o André)

const { sbSistemasService } = require("../config/supabaseSistemas");
const { createComment, updateCardField, moveCardToPhase, pipefyFetch } = require("./pipefy.service");
const { logger } = require("../logger");

const EMAIL_CRISTINA = "vendas.3@boxersoldas.com.br";
const EMAIL_ANDRE = "andre.coelho@boxersoldas.com.br";
const campoDoCard = (card, id) => { const f = (card.fields || []).find(x => x.field && x.field.id === id); return f && f.value != null ? String(f.value) : ""; };

// Mesmo pipe do agenteZen.service.js (FASE_VENDA_EFETIVA) e do auditorCorrecoes.service.js (PIPE_ID).
const PIPE_ID = "307242360";

// Mapeamento: valor do campo "comercial" (planilha IBGE) → dados do representante
const MAPA_COMERCIAL = {
    "Interno - Cris": { tipo: "cris" },
    "Victor Representante":          { tipo: "rep", erp: "25764", email: "victor@vlmrepresentacoes.com.br",             nome: "Victor (VLM Representações)" },
    "Chico":                         { tipo: "rep", erp: "53685", email: "representacaofmc1@gmail.com",                 nome: "Francisco Campopiano" },
    "Fernando Augusto":              { tipo: "rep", erp: "25776", email: "fergeorgetto@gmail.com",                      nome: "Fernando Augusto Georgetto" },
    "Hugo Lestenski Carpanese":      { tipo: "rep", erp: "57905", email: "carpanesehugo@gmail.com",                     nome: "Hugo Lestenski Carpanese" },
    "P Mancini":                     { tipo: "rep", erp: "25896", email: "caio@pmancini.com.br",                        nome: "P. Mancini Representações" },
    "Fernando Marques Representante":{ tipo: "rep", erp: "26003", email: "marquesrep@hotmail.com",                     nome: "Fernando Marques" },
    "Rodrigues Representacoes":      { tipo: "rep", erp: "25996", email: "rodriguescostarepresentacoes@gmail.com",     nome: "Rodrigues Representações" },
    "Representacoes Patrick":        { tipo: "rep", erp: "25931", email: "thepartnerrepresentacoes@gmail.com",         nome: "Patrick Ferreira de Souza" },
};

// Cache de representante_id (UUID do hub) por erp_representante_id — evita N queries por rodada
const _cacheRepId = new Map();
async function hubRepresentanteId(erp) {
    if (_cacheRepId.has(erp)) return _cacheRepId.get(erp);
    try {
        const rows = await sbSistemasService(`/hub_representantes?erp_representante_id=eq.${erp}&select=id&limit=1`, "GET", null, { "Accept-Profile": "comercial" });
        const id = Array.isArray(rows) && rows[0] ? rows[0].id : null;
        _cacheRepId.set(erp, id);
        return id;
    } catch (e) {
        logger.warn({ message: "revendaLeads: erro ao buscar hub_representantes", erp, error: e.message });
        return null;
    }
}

// 21/12/2026, pedido do André: "sempre que aparecer cliente no Pipefy
// revenda, confrontar com o ZEN pra ver se já existe antes de enviar ao
// Hub" -- hub_clientes já é sincronizado do ZEN (sync-zen-clientes no Hub),
// então consultar ali é equivalente e muito mais barato que bater direto no
// ZEN aqui. Cache simples por CNPJ (mesma rodada do auditor não repete).
const _cacheClienteAtivo = new Map();
async function clienteJaAtivo(cnpj) {
    if (!cnpj) return null;
    if (_cacheClienteAtivo.has(cnpj)) return _cacheClienteAtivo.get(cnpj);
    try {
        const rows = await sbSistemasService(`/hub_clientes?cnpj=eq.${cnpj}&status_cadastro=eq.ativo&select=id,razao_social,nome_fantasia`, "GET", null, { "Accept-Profile": "comercial" });
        const cliente = Array.isArray(rows) && rows[0] ? rows[0] : null;
        _cacheClienteAtivo.set(cnpj, cliente);
        return cliente;
    } catch (e) {
        logger.warn({ message: "revendaLeads: erro ao confrontar CNPJ com hub_clientes", cnpj, error: e.message });
        return null;
    }
}

// 21/12/2026, pedido do André: não basta fechar o lead sozinho no Hub (como
// fazia antes) -- quando o CNPJ já é cliente ativo, o representante nem deve
// VER o card: tira do fluxo do Hub inteiramente, marca no Pipefy quem atende
// e manda pra Perdidos. Carteira prioriza origem='cadastro_zen' (vendedor
// ATUAL do cadastro no ZEN, REGRA 28 do CLAUDE.md) -- só cai pra outra origem
// (ex. venda_zen) se o cliente não tiver vendedor de cadastro vinculado.
async function representanteDaCarteira(clienteId) {
    try {
        const rows = await sbSistemasService(
            `/hub_carteira?cliente_id=eq.${clienteId}&select=representante_id,origem,hub_representantes(nome)&order=origem.asc&limit=5`,
            "GET", null, { "Accept-Profile": "comercial" }
        );
        if (!Array.isArray(rows) || !rows.length) return null;
        const escolhido = rows.find(r => r.origem === "cadastro_zen") || rows[0];
        return escolhido.hub_representantes ? { nome: escolhido.hub_representantes.nome } : null;
    } catch (e) {
        logger.warn({ message: "revendaLeads: erro ao buscar carteira do cliente", clienteId, error: e.message });
        return null;
    }
}

// Fase "Perdidos" do pipe de revenda -- resolvida por nome (regex já usada em
// auditorCorrecoes.service.js pra identificar essa fase), nunca hardcodada:
// mesmo padrão de idDaEtiqueta(). Cache simples: fases não mudam em runtime.
let _faseIdPerdidos = null;
async function faseIdPerdidos() {
    if (_faseIdPerdidos) return _faseIdPerdidos;
    const fases = (await pipefyFetch(`query($id: ID!) { pipe(id: $id) { phases { id name } } }`, { id: PIPE_ID })).pipe.phases || [];
    const fase = fases.find(f => /^perdidos/i.test(f.name));
    if (!fase) throw new Error('fase "Perdidos" não encontrada no pipe ' + PIPE_ID);
    _faseIdPerdidos = String(fase.id);
    return _faseIdPerdidos;
}

// Marca o card como já-cliente e tira ele do fluxo: campo "representante" +
// comentário explicando + move pra Perdidos. Não toca hub_leads_revenda --
// esse card nunca deveria ter chegado no Hub.
async function fecharComoJaCliente(cardId, cliente, rep) {
    const nomeCliente = cliente.razao_social || cliente.nome_fantasia || "cliente";
    try { await updateCardField(cardId, "representante", rep.nome); } catch (e) { logger.warn({ message: "revendaLeads: falha ao gravar representante no card de já-cliente", cardId, error: e.message }); }
    await createComment(cardId,
        `CNPJ já é cliente Boxer ativo (${nomeCliente}), atendido por ${rep.nome}. Card movido para Perdidos -- não precisa passar pelo Hub.`
    ).catch(e => logger.warn({ message: "revendaLeads: falha ao comentar card de já-cliente", cardId, error: e.message }));
    const fase = await faseIdPerdidos();
    await moveCardToPhase(cardId, fase);
}

// Grava/atualiza o lead na tabela hub_leads_revenda (upsert por card_id).
// Roda em background — falha não derruba a rodada do auditor.

// Quem entrou em contato (nome, telefone) e quando (14/12/2026, pedido do André para a tela de Clientes do Hub). Só devolve o que tem valor,
// para o PATCH nunca apagar o que já está na linha. Data real do contato: "Data de criação (RD)" do card migrado; sem ela, a criação do card.
function contatoParaHub(c = {}) {
    const o = {};
    if (c.nome && String(c.nome).trim()) o.contato_nome = String(c.nome).trim();
    const tel = String(c.telefone || "").trim(); if (tel) o.contato_telefone = tel;
    // 21/12/2026, pedido do André: o card do Pipefy sempre tem o campo
    // "e_mail" (já usado em motorPciDados.service.js/agentePciResumo.service.js),
    // mas nunca chegava até o Hub -- hub_leads_revenda.contato_email (coluna
    // nova) grava os dois quando existirem; a tela mostra telefone e e-mail
    // juntos quando ambos vierem preenchidos.
    const email = String(c.email || "").trim(); if (email) o.contato_email = email;
    if (c.em) o.contato_em = c.em;
    return o;
}
function contatoDoCard(cardRaw) {
    const f = id => { const x = ((cardRaw.fields || []).find(y => y.field && y.field.id === id) || {}).value; return x == null ? "" : String(x).replace(/^\[\s*"?|"?\s*\]$/g, "").trim(); };
    const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(f("data_de_cria_o_rd"));
    const em = m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], 12)).toISOString() : (cardRaw.created_at || null);
    return { nome: f("nome_do_contato"), telefone: f("telefone"), email: f("e_mail"), em };
}

async function upsertLead({ cardId, titulo, cidade, estado, ibge, comercial, erpRepresentante, cnpj, modeloLoja, contato = {} }) {
    try {
        const representante_id = erpRepresentante ? await hubRepresentanteId(erpRepresentante) : null;
        // 21/12/2026: rede de segurança só pro caso raro de cliente ativo SEM
        // carteira vinculada (rotearLeadRevenda já intercepta e tira do Hub
        // ANTES daqui quando tem carteira -- ver fecharComoJaCliente) -- entra
        // direto fechado (status 'vendido' + cliente_id), nunca 'aguardando'.
        const cliente = cnpj ? await clienteJaAtivo(cnpj) : null;
        const payload = {
            card_id: String(cardId),
            titulo: titulo || null,
            cidade: cidade || null,
            estado: estado || null,
            ibge: ibge ? String(ibge) : null,
            comercial: comercial || null,
            representante_id,
            cnpj: cnpj || null,
            interesse: "Revenda",
            modelo_loja: modeloLoja || null,
            origem_marketing: true,
            ativo: true, ...contatoParaHub(contato),
            ...(cliente ? { status: "vendido", cliente_id: cliente.id, vendido_em: new Date().toISOString() } : {}),
        };
        const schema = { "Accept-Profile": "comercial", "Content-Profile": "comercial" };
        await sbSistemasService(`/hub_leads_revenda?card_id=eq.${encodeURIComponent(cardId)}&select=id`, "GET", null, schema)
        .then(async rows => {
            if (Array.isArray(rows) && rows.length > 0) {
                await sbSistemasService(`/hub_leads_revenda?card_id=eq.${encodeURIComponent(cardId)}`, "PATCH",
                    { representante_id, ibge: payload.ibge, comercial: payload.comercial, cidade: payload.cidade, estado: payload.estado, ...contatoParaHub(contato),
                      ...(cliente ? { status: "vendido", cliente_id: cliente.id, vendido_em: new Date().toISOString() } : {}) }, schema);
            } else {
                await sbSistemasService(`/hub_leads_revenda`, "POST", payload, schema);
            }
        });
    } catch (e) {
        logger.warn({ message: "revendaLeads: falha ao upsert hub_leads_revenda", cardId, error: e.message });
    }
}

// Decide o roteamento do lead de revenda.
// Retorna o mesmo formato que validarComMotor: { esperado, pciPlano, motivoSemEsperado? }
// Efeito colateral: dispara upsertLead em background para representantes.
async function rotearLeadRevenda(cardRaw, estadoCard, deps, aplicar = true) {
    const motor = deps.motor;
    const cnpj = String(campoDoCard(cardRaw, "cnpj")).replace(/\D/g, "");
    const modeloLoja = campoDoCard(cardRaw, "modelo_de_loja_se_revenda");

    // 21/12/2026, pedido do André: CNPJ já cliente ativo COM representante de
    // carteira definido nunca entra no Hub nem precisa de roteamento --
    // resolve tudo aqui no Pipefy (campo representante + comentário + move
    // pra Perdidos) e avisa o chamador pra não fazer mais nada com este card
    // (ver "jaEhClientePerdido" em auditorCorrecoes.service.js). Em modo
    // relatório (aplicar=false) só sinaliza, nunca mexe no card de verdade --
    // mesmo padrão "aplicar ? fez : faria" do resto do auditor. Sem carteira
    // vinculada (caso raro): segue o fluxo normal abaixo, como antes.
    if (cnpj) {
        const cliente = await clienteJaAtivo(cnpj);
        if (cliente) {
            const rep = await representanteDaCarteira(cliente.id);
            if (rep) {
                if (!aplicar) return { jaEhClientePerdido: true, jaClienteRep: rep.nome, pciPlano: null };
                try {
                    await fecharComoJaCliente(String(cardRaw.id), cliente, rep);
                    return { jaEhClientePerdido: true, jaClienteRep: rep.nome, pciPlano: null };
                } catch (e) {
                    logger.warn({ message: "revendaLeads: falha ao fechar card de já-cliente, segue fluxo normal", card: cardRaw.id, error: e.message });
                }
            }
        }
    }

    // Tenta resolver a geo para encontrar o município na planilha
    let area = null;
    let geo = null;
    try {
        const analise = await deps.motor.analisarCard(cardRaw, await deps.contextoMotor());
        geo = analise && analise.geo;
        if (geo && geo.ibge) area = motor.areaDoMunicipio(geo.ibge);
    } catch {}

    const comercial = area && area.comercial ? String(area.comercial).trim() : null;
    const mapeado = comercial ? MAPA_COMERCIAL[comercial] : null;

    // Cidade sem mapeamento ou completamente desconhecida: alerta o André
    if (!comercial || !mapeado) {
        return {
            pciPlano: null,
            esperado: { email: EMAIL_CRISTINA, nome: "Cristina A. Lima Perez", firme: true, motivo: "lead de revenda com cidade não identificada: Cristina recebe temporariamente até o André rotear" },
            motivoSemEsperado: comercial ? `cidade mapeada como "${comercial}" não tem representante definido` : "cidade do lead não foi identificada (CEP/CNPJ insuficientes)",
        };
    }

    if (mapeado.tipo === "cris") {
        // await: sem isso o upsert roda fire-and-forget e a Vercel pode congelar a função
        // antes da gravação terminar (encontrado em 04/12 — 4 dos 6 leads citados pelo André
        // tinham o responsável certo no Pipefy mas nunca ganharam linha em hub_leads_revenda).
        await upsertLead({ cardId: cardRaw.id, titulo: cardRaw.title, cidade: estadoCard.cidade, estado: estadoCard.estado, ibge: geo && geo.ibge, comercial, cnpj, modeloLoja, contato: contatoDoCard(cardRaw) }).catch(() => {});
        return {
            pciPlano: null,
            esperado: { email: EMAIL_CRISTINA, nome: "Cristina A. Lima Perez", firme: true, motivo: `lead de revenda em região Boxer Interno (${estadoCard.cidade || comercial}): a Cristina atende` },
        };
    }

    // Representante externo: André fica como responsável no Pipefy (pode acompanhar),
    // representante entra no campo "representante" do card e vê o lead no Hub.
    await upsertLead({ cardId: cardRaw.id, titulo: cardRaw.title, cidade: estadoCard.cidade, estado: estadoCard.estado, ibge: geo && geo.ibge, comercial, erpRepresentante: mapeado.erp, cnpj, modeloLoja, contato: contatoDoCard(cardRaw) }).catch(() => {});

    return {
        pciPlano: null,
        esperado: { email: EMAIL_ANDRE, nome: "André Coelho", firme: true, motivo: `lead de revenda em região de ${mapeado.nome}: André acompanha no Pipefy, representante vê no Hub` },
        representantePipefy: mapeado.nome,
    };
}

module.exports = { rotearLeadRevenda, upsertLead, contatoParaHub, contatoDoCard, MAPA_COMERCIAL };
