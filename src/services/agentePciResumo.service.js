// RESUMO DIÁRIO DO AGENTE PCI: um e-mail por dia (06h de Brasília, junto da rodada da manhã do auditor; resume o DIA ANTERIOR) com tudo que o agente fez nos cards da fase Lead — o que ALTEROU, o que INSERIU, o que ficou
// EM DÚVIDA por falta de informação, o que uma pessoa já resolveu e as falhas. A fonte é a tabela AuditLogs (actions agente_pci_*), que guarda o antes/depois de cada campo.
// Sem atividade no dia, não envia nada.

const DESTINATARIOS_RESUMO = ["andre.coelho@boxersoldas.com.br", "marketing@boxersoldas.com.br", "lucas.landriny@boxersoldas.com.br"];
const esc = s => String(s == null ? "" : s).replace(/[&<>]/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[m]));
const link = id => `https://app.pipefy.com/open-cards/${id}`;
const meta = m => (typeof m === "string" ? JSON.parse(m) : m) || {};

// linhas = registros de AuditLogs do dia (action, entity_id, status, metadata, createdAt). Função pura.
function resumir(linhas) {
    const r = { blindados: [], gravados: [], duvidas: [], resolvidosManual: [], ignorados: [], falhas: [], reanalisados: 0 };
    for (const l of linhas) {
        const m = meta(l.metadata); const base = { cardId: l.entity_id, titulo: m.titulo || l.entity_id };
        if (l.action === "agente_pci_gravou") {
            r.gravados.push({ ...base, campos: m.campos || [] });
            (m.falhas || []).forEach(f => r.falhas.push({ ...base, ...f }));
        } else if (l.action === "agente_pci_avisou") {
            if (m.reanalisadoSemMudanca) continue;                       // renovação silenciosa: não é novidade
            r.duvidas.push({ ...base, motivos: (m.aviso && m.aviso.motivos) || [], sugestao: m.aviso && m.aviso.sugestao, pciLimpo: (m.campos || []).some(c => c.campo === "perfil_pci" && c.para == null) });
            (m.falhas || []).forEach(f => r.falhas.push({ ...base, ...f }));
        } else if (l.action === "agente_pci_blindou") {
            if (m.reanalisadoSemMudanca) continue;
            r.blindados.push({ ...base, blindado: m.blindado || {}, responsavelAtual: m.responsavelAtual || null, campos: m.campos || [] });
            (m.falhas || []).forEach(f => r.falhas.push({ ...base, ...f }));
        } else if (l.action === "agente_pci_falhou") {   // gravação que falhou por inteiro (será tentada de novo)
            (m.falhas || []).forEach(f => r.falhas.push({ ...base, ...f }));
        } else if (l.action === "agente_pci_resolvido") r.resolvidosManual.push(base);
        else if (l.action === "agente_pci_ignorou") r.ignorados.push({ ...base, motivo: m.motivo || "" });
    }
    return r;
}

function montarEmailResumo(linhas, { dataBr = "", limiteDia = 50 } = {}) {
    const r = resumir(linhas);
    const atuou = r.gravados.length + r.duvidas.length + r.blindados.length + r.resolvidosManual.length + r.falhas.length;
    if (!atuou && !r.ignorados.length) return null;
    const th = "padding:6px 8px;text-align:left", td = "padding:6px 8px;border-bottom:1px solid #e5e7eb;vertical-align:top";
    const tabela = (cab, linhasHtml) => `<table style="border-collapse:collapse;width:100%;margin-bottom:18px"><tr style="background:#1d327b;color:#fff">${cab.map(c => `<th style="${th}">${c}</th>`).join("")}</tr>${linhasHtml}</table>`;
    const a = (c) => `<a href="${link(c.cardId)}">${esc(c.titulo)}</a>`;

    // alterado = campo que já tinha valor; inserido = campo que estava vazio
    const alterados = [], inseridos = [];
    for (const g of r.gravados) for (const c of g.campos) (c.de ? alterados : inseridos).push({ ...g, ...c });
    const linhaCampo = x => `<tr><td style="${td}">${a(x)}</td><td style="${td}">${esc(x.rotulo)}</td><td style="${td}">${x.de ? esc(x.de) + " → " : ""}<b>${esc(x.para == null ? "(vazio)" : x.para)}</b></td></tr>`;

    // falta de informação: motivos agregados
    const porMotivo = new Map();
    for (const d of r.duvidas) for (const m of (d.motivos.length ? d.motivos : ["sem motivo informado"])) porMotivo.set(m, (porMotivo.get(m) || 0) + 1);
    const motivosOrd = [...porMotivo.entries()].sort((x, y) => y[1] - x[1]);
    const ignPorMotivo = new Map(); for (const i of r.ignorados) { const k = String(i.motivo).replace(/\(.*?\)/g, "").trim() || "outro"; ignPorMotivo.set(k, (ignPorMotivo.get(k) || 0) + 1); }

    const kpi = (n, t) => `<td style="padding:10px 14px;background:#f3f4f6;border-radius:6px;text-align:center"><div style="font-size:22px;font-weight:bold">${n}</div><div style="font-size:12px;color:#4b5563">${t}</div></td><td style="width:8px"></td>`;
    const cardsTratados = r.gravados.length + r.duvidas.length + r.resolvidosManual.length;
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111827;max-width:900px">
<p>Resumo do <b>Agente PCI</b> — dia${dataBr ? " — " + dataBr : ""}. Ele só atua em cards da fase <b>Lead</b>, e só nos campos: PCI, Revenda/Loja, Representante, Segmento, CEP, Estado, Cidade, Classe de preço, Responsável, etiqueta ⚠ Incompleto e comentário.</p>
<table style="border-collapse:separate;margin-bottom:16px"><tr>${kpi(r.gravados.length, "cards classificados")}${kpi(r.duvidas.length, "em dúvida (PCI em branco)")}${kpi(r.blindados.length, "blindados (revenda)")}${kpi(r.resolvidosManual.length, "resolvidos à mão")}${kpi(r.falhas.length, "falhas de gravação")}${kpi(`${cardsTratados}/${limiteDia}`, "limite diário usado")}</tr></table>
${r.gravados.length ? `<h3>Classificados — o que foi inserido (campo estava vazio)</h3>${inseridos.length ? tabela(["Card", "Campo", "Valor inserido"], inseridos.map(linhaCampo).join("")) : "<p>Nada foi inserido em campo vazio.</p>"}
<h3>Classificados — o que foi alterado (campo já tinha valor)</h3>${alterados.length ? tabela(["Card", "Campo", "Antes → Depois"], alterados.map(linhaCampo).join("")) : "<p>Nenhum valor existente foi alterado.</p>"}` : ""}
${r.duvidas.length ? `<h3>Informação que faltou para classificar (${r.duvidas.length} card(s) em dúvida)</h3>
${tabela(["Motivo", "Cards"], motivosOrd.map(([m, n]) => `<tr><td style="${td}">${esc(m)}</td><td style="${td}">${n}</td></tr>`).join(""))}
${tabela(["Card", "O que falta / por quê", "Sugestão (não aplicada)"], r.duvidas.map(d => `<tr><td style="${td}">${a(d)}</td><td style="${td}">${esc(d.motivos.join("; "))}${d.pciLimpo ? "<br><i>PCI antigo foi limpo</i>" : ""}</td><td style="${td}">${esc(d.sugestao || "—")}</td></tr>`).join(""))}
<p style="color:#4b5563">Cada card em dúvida recebeu a etiqueta ⚠ Incompleto e um comentário. Quando alguém corrigir o card, o agente reanalisa sozinho e tira a etiqueta.</p>` : ""}
${r.blindados.length ? `<h3>Leads blindados pela revenda (${r.blindados.length}): a Boxer não deve atender</h3>${tabela(["Card", "Por que está blindado", "Responsável hoje"], r.blindados.map(b => `<tr><td style="${td}">${a(b)}</td><td style="${td}">${esc((b.blindado && b.blindado.motivo) || "")}${b.blindado && b.blindado.cardId ? ` — <a href="${link(b.blindado.cardId)}">card da revenda</a>` : ""}</td><td style="${td}">${esc(b.responsavelAtual || "—")}</td></tr>`).join(""))}<p style="color:#4b5563">Se o responsável for um vendedor Boxer, vale tirar o card dele. Possível duplicado: juntar ou fechar com a revenda.</p>` : ""}
${r.resolvidosManual.length ? `<h3>Cards em dúvida que uma pessoa já resolveu</h3><p>${r.resolvidosManual.map(a).join(" · ")}</p>` : ""}
${r.falhas.length ? `<h3>Falhas de gravação</h3>${tabela(["Card", "Campo", "Erro"], r.falhas.map(f => `<tr><td style="${td}">${a(f)}</td><td style="${td}">${esc(f.campo)}</td><td style="${td}">${esc(f.erro)}</td></tr>`).join(""))}` : ""}
${r.ignorados.length ? `<h3>Não alterados (${r.ignorados.length})</h3>${tabela(["Motivo", "Cards"], [...ignPorMotivo.entries()].map(([m, n]) => `<tr><td style="${td}">${esc(m)}</td><td style="${td}">${n}</td></tr>`).join(""))}` : ""}
<p style="color:#6b7280;font-size:12px">Tudo que o agente grava fica registrado (antes e depois) na auditoria do Portal e pode ser desfeito card a card.</p></div>`;
    return { assunto: `Agente PCI — resumo do dia: ${r.gravados.length} classificado(s), ${r.duvidas.length} em dúvida${dataBr ? " — " + dataBr : ""}`, html, contagem: { gravados: r.gravados.length, duvidas: r.duvidas.length, resolvidos: r.resolvidosManual.length, ignorados: r.ignorados.length, falhas: r.falhas.length } };
}

// dia: "anterior" (padrão, o resumo das 06h) ou "hoje" (resumo parcial do dia corrente, sob demanda). Parâmetros extras: para (lista de destinatários) e ate (data limite não usada).
async function enviarResumoDiario({ sequelize, enviarEmail, agora = new Date(), dia = "anterior", para: paraManual = null } = {}) {
    const ref = dia === "hoje" ? agora : new Date(agora.getTime() - 86400000);
    const { QueryTypes } = require("sequelize");
    const linhas = await sequelize.query(`SELECT action, entity_id, status, metadata, "createdAt" FROM "AuditLogs" WHERE action LIKE 'agente\\_pci\\_%' ESCAPE '\\' AND action <> 'agente_pci_desfez' AND ("createdAt" AT TIME ZONE 'America/Sao_Paulo')::date = (CAST(:ref AS timestamptz) AT TIME ZONE 'America/Sao_Paulo')::date ORDER BY "createdAt"`, { replacements: { ref: ref.toISOString() }, type: QueryTypes.SELECT });
    const mail = montarEmailResumo(linhas, { dataBr: ref.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) + (dia === "hoje" ? " (parcial de hoje)" : ""), limiteDia: Number(process.env.AGENTE_PCI_LIMITE_DIA) || 50 });
    if (!mail) return { enviado: false, motivo: "sem atividade no dia anterior" };
    const para = paraManual || (process.env.AGENTE_PCI_EMAIL_RESUMO ? process.env.AGENTE_PCI_EMAIL_RESUMO.split(",").map(s => s.trim()).filter(Boolean) : DESTINATARIOS_RESUMO);
    const ok = await enviarEmail(para, mail.assunto, mail.html);
    return { enviado: ok !== false, para, ...mail.contagem };
}

module.exports = { DESTINATARIOS_RESUMO, resumir, montarEmailResumo, enviarResumoDiario };
