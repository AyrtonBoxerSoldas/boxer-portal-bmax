const { sequelize } = require("../database");
const { QueryTypes } = require("sequelize");
const { logger } = require("../logger");

// Card 12A que o controle do Portal já deu como VENCIDO ou PERDIDO mas que seguiu ABERTO no Pipefy (14/12/2026).
// Origem do problema: o robô dos 60 dias arquivava o lead quando o CRM era o RD; o card do Pipefy (cópia da migração de 18/11) nunca acompanhou,
// e o robô pula toda linha já arquivada. Resultado: dois cards "ativos" para o mesmo CNPJ (caso Companhia Brasileira, Aldesoldas x Metatrônica).
// Aqui o desfecho gravado no controle é aplicado ao card: fase final (+ etiqueta/comentário). Idempotente: depois de movido o card deixa de ser candidato.

const FASES_FINAIS = new Set(["venda efetiva", "perdidos | sem perfil", "entrega tecnica", "entrega técnica", "timming"]);
const LIMITE_POR_RODADA = 20;
const norm = t => String(t || "").trim().toLowerCase();
const ehFinal = fase => FASES_FINAIS.has(norm(fase));

// Candidatos pelo cache (a fase é conferida de novo ao vivo antes de mexer)
async function listarCandidatos() {
    const idNoRd = `NULLIF(btrim(jsonb_path_query_first(c.card, '$.fields[*] ? (@.field.id == "id_no_rd").value') #>> '{}', '[]" '), '')`;
    const rows = await sequelize.query(
        `SELECT c.card_id::text AS card_id, c.card->>'title' AS titulo, c.card->'current_phase'->>'name' AS fase, p.deal_id,
                CASE WHEN p.resultado IN ('vencido','perdido') THEN p.resultado ELSE 'vencido' END AS desfecho
           FROM bmax_pci12a_prazo p
           JOIN bmax_pipefy_cache_cards c ON c.pipe = 'CRM BOXER SOLDAS' AND (c.card_id::text = p.deal_id OR ${idNoRd} = p.deal_id)
          WHERE p.resultado IN ('vencido','perdido') OR (p.resultado IS NULL AND p.arquivado_em IS NOT NULL)`,
        { type: QueryTypes.SELECT }
    );
    const vistos = new Set();
    return rows.filter(r => !ehFinal(r.fase) && !vistos.has(r.card_id) && vistos.add(r.card_id));
}

async function lerVivo(cardId) {
    const P = require("./pipefy.service");
    const c = (await P.pipefyFetch(`query($id: ID!) { card(id: $id) { current_phase { name } fields { value field { id } } } }`, { id: String(cardId) })).card;
    if (!c) return null;
    const pci = (c.fields.find(f => f.field && f.field.id === "perfil_pci") || {}).value || "";
    return { fase: c.current_phase && c.current_phase.name, pci };
}

async function moverParaFinal(cardId, desfecho) {
    const C = require("../config/constants");
    await require("./rd.leads.service").updateLead(cardId, { data: { stage_id: desfecho === "perdido" ? C.RD_STAGE_PERDIDO_REVENDA : C.RD_STAGE_PERDIDO } });
}

async function reconciliarCardsAbertos({ dryRun = false, deps = {} } = {}) {
    const d = { listar: listarCandidatos, vivo: lerVivo, mover: moverParaFinal, ...deps };
    if (!d.rastrear) d.rastrear = (dealId, desfecho) => desfecho === "vencido" ? require("./pci12Rastreio.service").registrarVencido(dealId) : null;
    if (!d.comentar) d.comentar = (cardId, txt) => require("./pipefy.service").createComment(cardId, txt);
    const res = { candidatos: 0, fechados: [], pulados: [], erros: 0 };
    const lista = await d.listar();
    res.candidatos = lista.length;
    for (const x of lista.slice(0, LIMITE_POR_RODADA)) {
        try {
            const vivo = await d.vivo(x.card_id);
            if (!vivo) { res.pulados.push({ cardId: x.card_id, motivo: "card não encontrado" }); continue; }
            if (ehFinal(vivo.fase)) { res.pulados.push({ cardId: x.card_id, motivo: "já está em fase final" }); continue; }
            // o card pode ter mudado de PCI depois (virou outra venda): só mexe se ainda é 12A
            if (!/^PCI\s*12A$/i.test(String(vivo.pci || "").trim())) { res.pulados.push({ cardId: x.card_id, motivo: `PCI atual "${vivo.pci || "(vazio)"}" não é 12A` }); continue; }
            if (dryRun) { res.fechados.push({ cardId: x.card_id, titulo: x.titulo, desfecho: x.desfecho, simulado: true }); continue; }
            await d.mover(x.card_id, x.desfecho);
            const depois = await d.vivo(x.card_id);
            if (!depois || !ehFinal(depois.fase)) throw new Error(`o card continuou em "${depois && depois.fase}" depois de mover`);
            try { await d.rastrear(x.deal_id, x.desfecho); } catch (e) { logger.error({ message: "12a (card aberto): rastreio falhou", cardId: x.card_id, error: e.message }); }
            try { await d.comentar(x.card_id, `🤖 Portal BMax: o controle do 12A registra este lead como ${x.desfecho === "perdido" ? "PERDIDO pela revenda" : "com o PRAZO DE 60 DIAS VENCIDO"}, mas o card seguia aberto. Movido para "${depois.fase}" para refletir o desfecho (14/12/2026).`); } catch (e) { /* comentário é opcional */ }
            res.fechados.push({ cardId: x.card_id, titulo: x.titulo, desfecho: x.desfecho });
        } catch (e) {
            res.erros++;
            logger.error({ message: "12a (card aberto): falha ao fechar card", cardId: x.card_id, error: e.message });
        }
    }
    return res;
}

module.exports = { reconciliarCardsAbertos, listarCandidatos, ehFinal, FASES_FINAIS, LIMITE_POR_RODADA };
