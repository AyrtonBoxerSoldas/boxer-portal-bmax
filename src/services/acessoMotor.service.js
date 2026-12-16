// Quem pode abrir o BMax Motor é a lista comercial_bmax_admins (o Motor consulta por e-mail). Regra do André (08/12/2026): todo representante
// ativo e todo usuário interno Boxer entra automaticamente. Cria só o que falta (ignore-duplicates): nunca rebaixa um admin nem reativa quem foi desativado de propósito.
const { sbSistemasService } = require("../config/supabaseSistemas");
const { logger } = require("../logger");

async function garantirAcessoMotor(email, nome, perfil) {
    const em = String(email || "").trim().toLowerCase();
    if (!em || !em.includes("@")) return false;
    try {
        await sbSistemasService("/comercial_bmax_admins?on_conflict=email", "POST",
            { email: em, nome: nome || em, perfil: perfil || "usuario", ativo: true },
            { Prefer: "resolution=ignore-duplicates,return=minimal" });
        return true;
    } catch (e) {
        logger.error({ message: "Falha ao liberar acesso ao Motor", email: em, error: e.message });
        return false;
    }
}

// Confere se o e-mail tem uma linha ATIVA em comercial_bmax_admins — segunda
// camada de proteção do endpoint /api/motor/consulta-lead (varredura de
// segurança, 2026-12-11, item C2): o token do Supabase Auth só prova que a
// pessoa tem UMA conta no projeto boxer-sistemas (cadastro aberto), não que
// ela tem perfil no Motor. Em erro de rede/Supabase, nega por padrão.
async function temAcessoMotor(email) {
    const em = String(email || "").trim().toLowerCase();
    if (!em || !em.includes("@")) return false;
    try {
        const rows = await sbSistemasService(
            `/comercial_bmax_admins?email=eq.${encodeURIComponent(em)}&ativo=eq.true&select=email`
        );
        return Array.isArray(rows) && rows.length > 0;
    } catch (e) {
        logger.error({ message: "Falha ao conferir acesso ao Motor", email: em, error: e.message });
        return false;
    }
}

module.exports = { garantirAcessoMotor, temAcessoMotor };
