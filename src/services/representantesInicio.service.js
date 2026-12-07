// Data em que cada representante passou a valer no projeto BMax (regra do André, 07/12/2026).
// A comissão do representante só nasce de venda FECHADA a partir dessa data — a data que vale é a
// de fechamento da venda, nunca a do cadastro nem a do lançamento. Cadastro sem data (NULL) NÃO recebe
// comissão até alguém preencher: falhar para o lado seguro evita pagar quem ainda não começou.
const { sbSistemasService } = require("../config/supabaseSistemas");

const INICIO_PROJETO = "2026-05-01"; // venda dentro da janela do Portal sempre é >= esta data
let _cache = { mapa: null, ts: 0 };

const chave = s => String(s || "").trim().toLowerCase();

// -> Map(nome|alias|e-mail minúsculo -> { desde: "YYYY-MM-DD"|null, nome }) ; lança se o cadastro não puder ser lido
async function carregarInicios() {
    if (_cache.mapa && Date.now() - _cache.ts < 5 * 60 * 1000) return _cache.mapa;
    const rows = await sbSistemasService("/comercial_representantes_bmax?select=nome,email,rd_alias,bmax_desde");
    if (!Array.isArray(rows)) throw new Error("cadastro de representantes ilegível");
    const mapa = new Map();
    for (const r of rows) {
        const info = { desde: r.bmax_desde || null, nome: r.nome };
        for (const k of [r.nome, r.rd_alias, r.email]) {
            const c = chave(k);
            if (!c) continue;
            // dois cadastros para o mesmo nome (ex.: nome = e-mail): vale o que tem data
            if (!mapa.has(c) || (!mapa.get(c).desde && info.desde)) mapa.set(c, info);
        }
    }
    _cache = { mapa, ts: Date.now() };
    return mapa;
}

// Decide se o representante recebe comissão por uma venda fechada em `fechadaEm`.
// Retorna { ok, motivo }. Representante fora do cadastro mantém o comportamento antigo (ok), com motivo p/ log.
function representanteElegivel(mapa, nomeRep, fechadaEm) {
    const info = mapa.get(chave(nomeRep));
    if (!info) return { ok: true, motivo: "fora do cadastro" };
    if (!info.desde) return { ok: false, motivo: "cadastro sem data de início no BMax" };
    const fechada = fechadaEm ? String(fechadaEm).slice(0, 10) : null;
    if (!fechada) {
        // sem data de fechamento só dá para afirmar quem já estava no projeto desde o começo
        return info.desde <= INICIO_PROJETO ? { ok: true } : { ok: false, motivo: "venda sem data de fechamento e representante entrou depois do início do projeto" };
    }
    return fechada >= info.desde ? { ok: true } : { ok: false, motivo: `venda fechada em ${fechada}, antes do início do representante (${info.desde})` };
}

function limparCache() { _cache = { mapa: null, ts: 0 }; }

module.exports = { carregarInicios, representanteElegivel, limparCache, INICIO_PROJETO };
