// Endpoint de ações do Hub para leads de revenda.
// O Hub chama POST /api/hub-leads/acao com o JWT do Supabase boxer-sistemas.
// Este módulo valida o token, verifica permissão, atualiza hub_leads_revenda
// e comenta no card do Pipefy (em background — falha silenciosa).

const { SB_SISTEMAS_URL, sbSistemasService } = require("../config/supabaseSistemas");
const { createComment } = require("./pipefy.service");
const { logger } = require("../logger");

const SCHEMA = { "Accept-Profile": "comercial", "Content-Profile": "comercial" };

async function validarJwtHub(token) {
    const res = await fetch(`${SB_SISTEMAS_URL}/auth/v1/user`, {
        headers: {
            apikey: process.env.SUPABASE_ANON_KEY_SISTEMAS,
            Authorization: `Bearer ${token}`,
        },
    });
    if (!res.ok) return null;
    const u = await res.json();
    return u?.id ? { id: u.id, email: u.email } : null;
}

async function perfilHub(userId) {
    const rows = await sbSistemasService(
        `/hub_perfis?user_id=eq.${userId}&select=tipo,role,representante_id&limit=1`,
        "GET", null, SCHEMA
    );
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function nomeRepresentante(representanteId) {
    if (!representanteId) return null;
    try {
        const rows = await sbSistemasService(
            `/hub_representantes?id=eq.${representanteId}&select=nome&limit=1`,
            "GET", null, SCHEMA
        );
        return Array.isArray(rows) && rows[0]?.nome ? rows[0].nome : null;
    } catch { return null; }
}

async function registrarAcao({ token, leadId, acao, cnpj, motivo }) {
    const user = await validarJwtHub(token);
    if (!user) return { status: 401, error: "Token inválido ou expirado" };

    const perfil = await perfilHub(user.id);
    if (!perfil) return { status: 403, error: "Usuário sem perfil no Hub" };
    const isGestor = ["admin", "manager"].includes(perfil.role);
    if (perfil.tipo !== "representante" && !isGestor) {
        return { status: 403, error: "Acesso restrito a representantes" };
    }

    const rows = await sbSistemasService(
        `/hub_leads_revenda?id=eq.${leadId}&select=*&limit=1`, "GET", null, SCHEMA
    );
    const lead = Array.isArray(rows) && rows[0] ? rows[0] : null;
    if (!lead) return { status: 404, error: "Lead não encontrado" };

    if (!isGestor && perfil.representante_id && lead.representante_id !== perfil.representante_id) {
        return { status: 403, error: "Lead pertence a outro representante" };
    }

    if (lead.status === "cancelado" || lead.status === "vai_virar_boxer") {
        return { status: 409, error: `Lead já está ${lead.status}` };
    }

    const nome = (await nomeRepresentante(perfil.representante_id)) || user.email;
    let patch = {};
    let comentario = "";

    if (acao === "contato_feito") {
        patch = { status: "contato_feito" };
        comentario = `Contato feito com o lead pelo representante ${nome}. Status atualizado via Hub Boxer.`;
    } else if (acao === "vai_virar_boxer") {
        const cnpjLimpo = (cnpj || "").replace(/\D/g, "");
        if (cnpjLimpo.length !== 14) return { status: 400, error: "CNPJ inválido" };
        patch = { status: "vai_virar_boxer", cnpj: cnpjLimpo };
        comentario = `Representante ${nome} confirmou: lead vai iniciar cadastro Boxer. CNPJ: ${cnpjLimpo}. Proximo passo: cadastro no ZEN.`;
    } else if (acao === "cancelado") {
        if (!motivo?.trim()) return { status: 400, error: "Motivo obrigatorio para cancelamento" };
        patch = { status: "cancelado", motivo_cancelamento: motivo.trim() };
        comentario = `Lead cancelado pelo representante ${nome}. Motivo: ${motivo.trim()}.`;
    } else {
        return { status: 400, error: "Acao invalida" };
    }

    await sbSistemasService(`/hub_leads_revenda?id=eq.${leadId}`, "PATCH", patch, SCHEMA);

    if (lead.card_id) {
        createComment(String(lead.card_id), comentario).catch(e =>
            logger.warn({ message: "hubLeadsAcao: falha ao comentar no Pipefy", leadId, card_id: lead.card_id, error: e.message })
        );
    }

    return { status: 200, ok: true };
}

module.exports = { registrarAcao };
