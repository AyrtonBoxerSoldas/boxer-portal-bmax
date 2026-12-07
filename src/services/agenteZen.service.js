// Fase 3 do projeto "leads de revenda" (Agente ZEN): cruza o CNPJ dos leads já
// confirmados pelo representante (status vai_virar_boxer) com hub_clientes e
// hub_notas_fiscais (Supabase boxer-sistemas) para detectar cadastro e primeira
// venda, e cobra o representante quando um lead fica parado.
//
// Roda por fora do loop de cards do Pipefy em auditorCorrecoes.service.js —
// não compete com o orçamento de 40 ações por rodada (ver memória do projeto,
// "quarta camada do bug de roteamento"), porque lê os leads do Supabase
// (hub_leads_revenda), não do cache de cards.

const { sbSistemasService } = require("../config/supabaseSistemas");
const { createComment, moveCardToPhase } = require("./pipefy.service");
const { sendEmail } = require("./email.service");
const { MAPA_COMERCIAL } = require("./revendaLeads.service");
const { logger } = require("../logger");

const SCHEMA = { "Accept-Profile": "comercial", "Content-Profile": "comercial" };

// Pipefy, pipe 307242360 — conferido via API em 04/12/2026 (GET pipe.phases).
const FASE_VENDA_EFETIVA = "343660999";

const DIAS_COBRANCA_3 = 3;
const DIAS_COBRANCA_7 = 7;
const DIAS_ALERTA_ANDRE = 30;

const EMAIL_ANDRE = "andre.coelho@boxersoldas.com.br";
const HUB_URL = "https://app.boxersoldas.com.br/clientes.html";

const diasDesde = iso => (Date.now() - new Date(iso).getTime()) / 86400000;
const brl = v => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const esc = s => String(s == null ? "" : s).replace(/[&<>]/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[m]));

async function buscarClientePorCnpj(cnpj) {
    const rows = await sbSistemasService(`/hub_clientes?cnpj=eq.${encodeURIComponent(cnpj)}&select=id,razao_social&limit=1`, "GET", null, SCHEMA);
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function primeiraNotaAtiva(clienteId) {
    const rows = await sbSistemasService(
        `/hub_notas_fiscais?cliente_id=eq.${clienteId}&status=eq.ativa&ativo=eq.true&select=numero_nf,data_emissao,valor_total&order=data_emissao.asc&limit=1`,
        "GET", null, SCHEMA
    );
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function representanteDoLead(representanteId) {
    if (!representanteId) return null;
    const rows = await sbSistemasService(
        `/hub_perfis?representante_id=eq.${representanteId}&tipo=eq.representante&ativo=eq.true&select=user_id,nome&limit=1`,
        "GET", null, SCHEMA
    );
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function notificarRepresentante(userId, titulo, mensagem, leadId) {
    await sbSistemasService("/hub_notificacoes", "POST", {
        usuario_id: userId, tipo: "sistema", titulo, mensagem,
        referencia_tipo: "lead_revenda", referencia_id: leadId,
    }, SCHEMA);
}

// Lead confirmado pelo representante (vai_virar_boxer, com CNPJ) que já aparece cadastrado no ZEN.
async function detectarCadastros(leads, { dryRun, resultado }) {
    for (const lead of leads.filter(l => l.status === "vai_virar_boxer" && l.cnpj)) {
        try {
            const cliente = await buscarClientePorCnpj(lead.cnpj);
            if (!cliente) continue;
            resultado.cadastrados.push({ lead: lead.id, card: lead.card_id, cliente: cliente.razao_social });
            if (dryRun) continue;
            await sbSistemasService(`/hub_leads_revenda?id=eq.${lead.id}`, "PATCH",
                { status: "cadastrado", cliente_id: cliente.id, cadastrado_em: new Date().toISOString() }, SCHEMA);
            if (lead.card_id) {
                await createComment(String(lead.card_id),
                    `CNPJ ${lead.cnpj} já aparece cadastrado no ZEN (${cliente.razao_social}). Lead avança para acompanhamento de venda.`
                ).catch(e => logger.warn({ message: "agenteZen: falha ao comentar cadastro", card: lead.card_id, error: e.message }));
            }
        } catch (e) {
            resultado.erros.push({ lead: lead.id, erro: "detectar cadastro: " + String(e.message || e).slice(0, 160) });
        }
    }
}

// Lead já cadastrado (cliente_id resolvido) que ganhou a primeira NF ativa no ZEN.
// Nota: um lead que acabou de ser marcado "cadastrado" nesta MESMA rodada (por
// detectarCadastros) só é conferido aqui na rodada seguinte — o array `leads`
// é lido uma vez no início de rodar(), antes das escritas.
async function detectarVendas(leads, { dryRun, resultado }) {
    for (const lead of leads.filter(l => l.status === "cadastrado" && l.cliente_id)) {
        try {
            const nf = await primeiraNotaAtiva(lead.cliente_id);
            if (!nf) continue;
            resultado.vendidos.push({ lead: lead.id, card: lead.card_id, nf: nf.numero_nf, valor: nf.valor_total });
            if (dryRun) continue;
            await sbSistemasService(`/hub_leads_revenda?id=eq.${lead.id}`, "PATCH",
                { status: "vendido", vendido_em: new Date().toISOString() }, SCHEMA);
            if (lead.card_id) {
                await moveCardToPhase(String(lead.card_id), FASE_VENDA_EFETIVA).catch(e =>
                    logger.warn({ message: "agenteZen: falha ao mover card p/ Venda Efetiva", card: lead.card_id, error: e.message }));
                await createComment(String(lead.card_id),
                    `Primeira NF emitida: nº ${nf.numero_nf}, ${new Date(nf.data_emissao).toLocaleDateString("pt-BR")}, ${brl(nf.valor_total)}. Lead marcado como vendido.`
                ).catch(e => logger.warn({ message: "agenteZen: falha ao comentar venda", card: lead.card_id, error: e.message }));
            }
        } catch (e) {
            resultado.erros.push({ lead: lead.id, erro: "detectar venda: " + String(e.message || e).slice(0, 160) });
        }
    }
}

// Cobra o representante aos 3 e 7 dias sem avanço; a partir de 30 dias parado
// (em qualquer status aberto) gera achado para o e-mail do auditor (só avisa o André).
async function cobrarRepresentantes(leads, { dryRun, resultado }) {
    const abertos = leads.filter(l => ["aguardando", "contato_feito"].includes(l.status) && l.representante_id);
    for (const lead of abertos) {
        const idade = diasDesde(lead.criado_em);
        try {
            if (idade >= DIAS_COBRANCA_7 && !lead.cobranca_7d_em) {
                const rep = await representanteDoLead(lead.representante_id);
                if (rep && rep.user_id) {
                    resultado.cobrados7.push({ lead: lead.id, representante: rep.nome });
                    if (!dryRun) {
                        await notificarRepresentante(rep.user_id, "Lead de revenda sem retorno há 7 dias",
                            `O lead "${lead.titulo || lead.cidade}" está aguardando contato há ${Math.floor(idade)} dias. Atualize o status na aba Clientes do Hub.`, lead.id);
                        await sbSistemasService(`/hub_leads_revenda?id=eq.${lead.id}`, "PATCH", { cobranca_7d_em: new Date().toISOString() }, SCHEMA);
                    }
                }
            } else if (idade >= DIAS_COBRANCA_3 && !lead.cobranca_3d_em) {
                const rep = await representanteDoLead(lead.representante_id);
                if (rep && rep.user_id) {
                    resultado.cobrados3.push({ lead: lead.id, representante: rep.nome });
                    if (!dryRun) {
                        await notificarRepresentante(rep.user_id, "Novo lead de revenda aguardando contato",
                            `O lead "${lead.titulo || lead.cidade}" está com você há ${Math.floor(idade)} dias sem contato registrado.`, lead.id);
                        await sbSistemasService(`/hub_leads_revenda?id=eq.${lead.id}`, "PATCH", { cobranca_3d_em: new Date().toISOString() }, SCHEMA);
                    }
                }
            }
            if (idade >= DIAS_ALERTA_ANDRE) {
                resultado.parados.push({
                    chave: `lead_revenda_parado:${lead.id}`, grupo: "cards", checagem: "lead_revenda_parado", severidade: "media",
                    titulo: `Lead de revenda "${lead.titulo || lead.cidade}" parado há ${Math.floor(idade)} dias (status: ${lead.status})`,
                    detalhe: { lead: lead.id, card: lead.card_id, status: lead.status, dias: Math.floor(idade) },
                    link: lead.card_id && /^\d+$/.test(String(lead.card_id)) ? `https://app.pipefy.com/open-cards/${lead.card_id}` : null,
                    acao: "Conferir com o representante por que o lead não avançou.",
                });
            }
        } catch (e) {
            resultado.erros.push({ lead: lead.id, erro: "cobranca: " + String(e.message || e).slice(0, 160) });
        }
    }
}

function montarEmailLeadsNovos(nome, leads) {
    const linhas = leads.map(l => `<tr><td style="padding:6px 8px;border-bottom:1px solid #e5e7eb">${esc(l.titulo || l.cidade || "sem título")}</td><td style="padding:6px 8px;border-bottom:1px solid #e5e7eb">${esc([l.cidade, l.estado].filter(Boolean).join("/") || "—")}</td></tr>`).join("");
    return `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px">
        <h2 style="color:#333">Novo(s) lead(s) de revenda para você</h2>
        <p>Olá, ${esc(nome)}!</p>
        <p>Chegaram ${leads.length} lead(s) de revenda pra sua região:</p>
        <table style="border-collapse:collapse;width:100%;margin:16px 0">
            <tr style="background:#1d327b;color:#fff"><th style="padding:6px 8px;text-align:left">Lead</th><th style="padding:6px 8px;text-align:left">Cidade/UF</th></tr>
            ${linhas}
        </table>
        <p>Verifique os dados da revenda, entre em contato o quanto antes e vamos trazer mais esses clientes pra vender Boxer.</p>
        <p>Nos sinalize sempre o que for decidido entre vocês (contato feito, vai virar Boxer, ou não há interesse) para mantermos o acompanhamento correto.</p>
        <p style="margin-top:24px"><a href="${HUB_URL}" style="background:#1d327b;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none">Ver no Hub</a></p>
    </div>`;
}

// Avisa o representante dos leads de revenda que ele ainda não foi notificado —
// 1 e-mail por representante, agrupando todos os leads pendentes de aviso, com
// o André sempre em cópia. Só roda na rodada da manhã (06h), junto do resto dos
// disparos diários do auditor: André pediu em 07/12 pra não ficar enviando a
// cada rodada (06h E 13h) — vira "um e-mail por dia", não "toda hora".
// Idempotente via hub_leads_revenda.notificado_em: um lead só entra numa
// mensagem uma vez, nunca repete mesmo que o representante ainda não tenha
// avançado o status.
async function notificarLeadsNovos({ dryRun, resultado }) {
    const leads = await sbSistemasService(
        "/hub_leads_revenda?ativo=eq.true&notificado_em=is.null&comercial=not.is.null&select=id,titulo,cidade,estado,comercial",
        "GET", null, SCHEMA
    ).catch(e => { resultado.erros.push({ erro: "listar leads p/ notificar: " + e.message }); return []; });

    const porComercial = new Map();
    for (const l of leads) {
        if (!porComercial.has(l.comercial)) porComercial.set(l.comercial, []);
        porComercial.get(l.comercial).push(l);
    }

    for (const [comercial, itens] of porComercial) {
        const mapeado = MAPA_COMERCIAL[comercial];
        if (!mapeado || mapeado.tipo !== "rep" || !mapeado.email) continue;   // Interno-Cris ou comercial sem e-mail: não notifica por e-mail
        try {
            resultado.notificados.push({ representante: mapeado.nome, leads: itens.length });
            if (dryRun) continue;
            const html = montarEmailLeadsNovos(mapeado.nome, itens);
            const ok = await sendEmail(mapeado.email, `Novo(s) lead(s) de revenda para você (${itens.length})`, html, { cc: [EMAIL_ANDRE] });
            if (ok !== false) {
                await sbSistemasService(`/hub_leads_revenda?id=in.(${itens.map(i => i.id).join(",")})`, "PATCH", { notificado_em: new Date().toISOString() }, SCHEMA);
            }
        } catch (e) {
            resultado.erros.push({ erro: `notificar ${comercial}: ` + String(e.message || e).slice(0, 160) });
        }
    }
}

async function rodar({ dryRun = false, rodada = "manual" } = {}) {
    const resultado = { cadastrados: [], vendidos: [], cobrados3: [], cobrados7: [], parados: [], notificados: [], erros: [] };
    const leads = await sbSistemasService(
        "/hub_leads_revenda?ativo=eq.true&status=in.(aguardando,contato_feito,vai_virar_boxer,cadastrado)&select=*",
        "GET", null, SCHEMA
    ).catch(e => { resultado.erros.push({ erro: "listar hub_leads_revenda: " + e.message }); return []; });

    await detectarCadastros(leads, { dryRun, resultado });
    await detectarVendas(leads, { dryRun, resultado });
    await cobrarRepresentantes(leads, { dryRun, resultado });
    if (rodada === "manha") await notificarLeadsNovos({ dryRun, resultado });

    return resultado;
}

module.exports = { rodar, FASE_VENDA_EFETIVA };
