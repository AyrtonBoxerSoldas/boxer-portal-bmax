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

module.exports = { garantirAcessoMotor };
