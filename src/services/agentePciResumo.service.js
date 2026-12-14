// RESUMO DIÁRIO DO AGENTE PCI: um e-mail por dia (06h de Brasília, junto da rodada da manhã do auditor; resume o DIA ANTERIOR) com tudo que o agente fez nos cards da fase Lead.
// Formato (André, 01/12/2026): e-mail CURTO, em tabelas (um card por linha, campos marcados ✔ preencheu / ✎ alterou / — não mexeu) + planilha Excel anexa com o detalhe completo
// (antes e depois de cada campo, dúvidas, blindados, sem CNPJ, ignorados e falhas). A fonte é a tabela AuditLogs (actions agente_pci_*), que guarda o antes/depois de cada campo.
// Cada card aparece UMA vez (o último registro do dia); tentativa que falhou e foi refeita não vira falha no resumo. Sem atividade e sem pendência manual, não envia nada.

const DESTINATARIOS_RESUMO = ["andre.coelho@boxersoldas.com.br", "marketing@boxersoldas.com.br", "lucas.landriny@boxersoldas.com.br"];
const esc = s => String(s == null ? "" : s).replace(/[&<>]/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[m]));
const link = id => `https://app.pipefy.com/open-cards/${id}`;
const meta = m => (typeof m === "string" ? JSON.parse(m) : m) || {};

// colunas da matriz "card x campo" (campo do Pipefy -> título)
const COLUNAS = [["perfil_pci", "PCI"], ["revenda_loja", "Revenda"], ["representante", "Rep."], ["segmento_de_produto", "Segmento"], ["cep", "CEP"], ["cidade", "Cidade"], ["estado", "UF"], ["classe_de_pre_o", "Classe"], ["respons_vel", "Responsável"]];

// linhas = registros de AuditLogs do dia (action, entity_id, status, metadata, createdAt), em ordem cronológica. Função pura.
function resumir(linhas) {
    const r = { blindados: [], gravados: [], duvidas: [], resolvidosManual: [], ignorados: [], falhas: [] };
    // um card = um registro (o último do dia, ignorando as renovações silenciosas)
    const ultimo = new Map();
    for (const l of linhas) { if (meta(l.metadata).reanalisadoSemMudanca) continue; ultimo.set(String(l.entity_id), l); }
    for (const l of ultimo.values()) {
        const m = meta(l.metadata); const base = { cardId: l.entity_id, titulo: m.titulo || l.entity_id, hora: l.createdAt };
        const falhasDe = () => (m.falhas || []).forEach(f => r.falhas.push({ ...base, ...f }));
        if (l.action === "agente_pci_gravou") { r.gravados.push({ ...base, campos: m.campos || [] }); falhasDe(); }
        else if (l.action === "agente_pci_avisou") { r.duvidas.push({ ...base, motivos: (m.aviso && m.aviso.motivos) || [], sugestao: m.aviso && m.aviso.sugestao, pciAtual: (m.aviso && m.aviso.pciAtual) || null }); falhasDe(); }
        else if (l.action === "agente_pci_blindou") { r.blindados.push({ ...base, blindado: m.blindado || {}, responsavelAtual: m.responsavelAtual || null, campos: m.campos || [], moveu: !!m.moveu }); falhasDe(); }
        else if (l.action === "agente_pci_falhou") falhasDe();   // gravação que falhou por inteiro e ainda não foi refeita
        else if (l.action === "agente_pci_resolvido") r.resolvidosManual.push(base);
        else if (l.action === "agente_pci_ignorou") r.ignorados.push({ ...base, motivo: m.motivo || "" });
    }
    return r;
}

// Cards da fase Lead que o agente NÃO consegue classificar por falta de CNPJ válido (vazio, incompleto ou com dígito verificador errado): precisam de ação manual da equipe de cadastro.
function cnpjValido(raw) {
    const d = String(raw || "").replace(/\D/g, "");
    if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
    const dv = (base, pesos) => { const s = base.split("").reduce((a, n, i) => a + Number(n) * pesos[i], 0); const r = s % 11; return r < 2 ? 0 : 11 - r; };
    const d1 = dv(d.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    const d2 = dv(d.slice(0, 12) + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    return d.endsWith(String(d1) + String(d2));
}

async function listarLeadsSemCnpj(sequelize, { agora = new Date() } = {}) {
    const { QueryTypes } = require("sequelize");
    const rows = await sequelize.query("SELECT card_id::text AS id, card FROM bmax_pipefy_cache_cards WHERE pipe = 'CRM BOXER SOLDAS' AND card->'current_phase'->>'name' IN ('Lead', 'Em contato') ORDER BY (card->>'created_at') DESC", { type: QueryTypes.SELECT });
    const campo = (card, id) => { const x = (card.fields || []).find(y => y.field && y.field.id === id); return x && x.value != null ? String(x.value).replace(/^\[\s*"?|"?\s*\]$/g, "").replace(/\\"/g, '"').trim() : ""; };
    const out = [];
    for (const { id, card } of rows) {
        const bruto = campo(card, "cnpj"), d = bruto.replace(/\D/g, "");
        let problema = null;
        if (!d) problema = "CNPJ vazio"; else if (d.length !== 14) problema = "CNPJ incompleto (" + d.length + " dígitos)"; else if (!cnpjValido(d)) problema = "CNPJ com dígito verificador errado";
        if (!problema) continue;
        out.push({ id, titulo: card.title || id, link: link(id), problema, cnpj: bruto, criadoEm: card.created_at, dias: Math.floor((agora.getTime() - new Date(card.created_at).getTime()) / 86400000),
            responsavel: campo(card, "respons_vel"), etiquetas: (card.labels || []).map(l => l.name).join(", "), contato: [campo(card, "nome_do_contato"), campo(card, "telefone"), campo(card, "e_mail")].filter(Boolean).join(" · "),
            origem: [campo(card, "origem"), campo(card, "campanha"), campo(card, "fonte")].filter(Boolean).join(" / "), aplicacao: campo(card, "aplica_o") });
    }
    return out;
}

const marca = (campos, campo) => { const c = (campos || []).find(x => x.campo === campo); return c ? (c.de ? "alterou" : "preencheu") : null; };
const hora = d => { try { return new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch (_) { return ""; } };

function montarEmailResumo(linhas, { dataBr = "", limiteDia = 50, semCnpj = [], temPlanilha = true } = {}) {
    const r = resumir(linhas);
    const atuou = r.gravados.length + r.duvidas.length + r.blindados.length + r.resolvidosManual.length + r.falhas.length;
    if (!atuou && !r.ignorados.length && !semCnpj.length) return null;
    const th = "padding:5px 7px;text-align:left;font-size:12px", td = "padding:5px 7px;border-bottom:1px solid #e5e7eb;vertical-align:top;font-size:12px", tdc = td + ";text-align:center";
    const tabela = (cab, linhasHtml) => `<table style="border-collapse:collapse;width:100%;margin-bottom:16px"><tr style="background:#1d327b;color:#fff">${cab.map(c => `<th style="${th}">${c}</th>`).join("")}</tr>${linhasHtml}</table>`;
    const a = c => `<a href="${link(c.cardId)}">${esc(c.titulo)}</a>`;
    const kpi = (n, t) => `<td style="padding:8px 12px;background:#f3f4f6;border-radius:6px;text-align:center"><div style="font-size:20px;font-weight:bold">${n}</div><div style="font-size:11px;color:#4b5563">${t}</div></td><td style="width:6px"></td>`;
    const cell = m => m === "preencheu" ? '<span style="color:#15803d;font-weight:bold">✔</span>' : m === "alterou" ? '<span style="color:#b45309;font-weight:bold">✎</span>' : '<span style="color:#9ca3af">—</span>';
    const cardsTratados = r.gravados.length + r.duvidas.length + r.blindados.length + r.resolvidosManual.length;
    const curto = (s, n) => { const x = String(s || ""); return x.length > n ? x.slice(0, n - 1) + "…" : x; };

    const ignPorMotivo = new Map(); for (const i of r.ignorados) { const k = String(i.motivo).replace(/\(.*?\)/g, "").trim() || "outro"; ignPorMotivo.set(k, (ignPorMotivo.get(k) || 0) + 1); }
    const porMotivo = new Map(); for (const d of r.duvidas) { const k = curto((d.motivos[0] || "sem motivo informado").replace(/".*?"/g, "…"), 80); porMotivo.set(k, (porMotivo.get(k) || 0) + 1); }

    const html = `<div style="font-family:Arial,sans-serif;font-size:13px;color:#111827;max-width:920px">
<p>Resumo do <b>Agente PCI</b>${dataBr ? " — " + dataBr : ""}. Só atua em cards da fase <b>Lead</b>.${temPlanilha ? " O <b>detalhe completo</b> (antes e depois de cada campo) está na <b>planilha em anexo</b>." : ""}</p>
<table style="border-collapse:separate;margin-bottom:14px"><tr>${kpi(r.gravados.length, "classificados")}${kpi(r.duvidas.length, "em dúvida")}${kpi(r.blindados.length, "blindados")}${kpi(r.resolvidosManual.length, "resolvidos à mão")}${kpi(r.falhas.length, "falhas")}${kpi(semCnpj.length, "sem CNPJ (ação manual)")}${kpi(`${cardsTratados}/${limiteDia}`, "limite do dia")}</tr></table>
${r.gravados.length ? `<h3 style="margin:14px 0 4px">Classificados (${r.gravados.length})</h3><p style="margin:0 0 6px;color:#4b5563;font-size:12px"><span style="color:#15803d;font-weight:bold">✔</span> preencheu campo vazio &nbsp; <span style="color:#b45309;font-weight:bold">✎</span> alterou valor que já existia &nbsp; <span style="color:#9ca3af">—</span> não mexeu</p>
${tabela(["Card", ...COLUNAS.map(c => c[1])], r.gravados.map(g => `<tr><td style="${td}">${a(g)}</td>${COLUNAS.map(([k]) => `<td style="${tdc}">${cell(marca(g.campos, k))}</td>`).join("")}</tr>`).join(""))}` : ""}
${r.duvidas.length ? `<h3 style="margin:14px 0 4px">Em dúvida — falta informação (${r.duvidas.length})</h3>
${tabela(["Card", "Motivo", "PCI do card", "Sugestão (não aplicada)"], r.duvidas.map(d => `<tr><td style="${td}">${a(d)}</td><td style="${td}">${esc(curto((d.motivos[0] || "—").replace(/".*?"/g, "…"), 90))}${d.motivos.length > 1 ? " <i>(+" + (d.motivos.length - 1) + ")</i>" : ""}</td><td style="${td}">${esc(d.pciAtual || "—")}</td><td style="${td}">${esc(d.sugestao || "—")}</td></tr>`).join(""))}
<p style="margin:0 0 14px;color:#4b5563;font-size:12px">Motivos mais comuns: ${[...porMotivo.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([m, n]) => esc(m) + " (" + n + ")").join("; ")}. Esses cards ficam com a etiqueta ⚠ Incompleto; ao serem corrigidos, o agente reanalisa.</p>` : ""}
${r.blindados.length ? `<h3 style="margin:14px 0 4px">Blindados pela revenda (${r.blindados.length}) — a Boxer não atende</h3>${tabela(["Card", "Revenda", "Card da revenda", "Responsável antes", "Perdidos"], r.blindados.map(b => `<tr><td style="${td}">${a(b)}</td><td style="${td}">${esc((b.blindado && b.blindado.revenda) || "—")}</td><td style="${td}">${b.blindado && b.blindado.cardId ? `<a href="${link(b.blindado.cardId)}">abrir</a>` : "—"}</td><td style="${td}">${esc(b.responsavelAtual || "—")}</td><td style="${tdc}">${b.moveu ? "Sim" : "Não"}</td></tr>`).join(""))}` : ""}
${r.resolvidosManual.length ? `<h3 style="margin:14px 0 4px">Resolvidos à mão (${r.resolvidosManual.length})</h3><p style="margin:0 0 14px">${r.resolvidosManual.map(a).join(" · ")}</p>` : ""}
${r.falhas.length ? `<h3 style="margin:14px 0 4px">Falhas de gravação (${r.falhas.length})</h3>${tabela(["Card", "Campo", "Erro"], r.falhas.slice(0, 15).map(f => `<tr><td style="${td}">${a(f)}</td><td style="${td}">${esc(f.rotulo || f.campo)}</td><td style="${td}">${esc(f.erro)}</td></tr>`).join(""))}${r.falhas.length > 15 ? `<p style="margin:0 0 14px;color:#4b5563;font-size:12px">Mais ${r.falhas.length - 15} na planilha.</p>` : ""}` : ""}
${semCnpj.length ? `<h3 style="margin:14px 0 4px">⚠ Ação manual: ${semCnpj.length} card(s) em Lead sem CNPJ válido</h3><p style="margin:0 0 6px;color:#4b5563;font-size:12px">O agente não classifica sem o CNPJ. Preencher/corrigir no Pipefy; no ciclo seguinte ele classifica.</p>${tabela(["Card", "Problema", "Em Lead há", "Responsável"], semCnpj.map(s => `<tr><td style="${td}"><a href="${s.link}">${esc(s.titulo)}</a></td><td style="${td}">${esc(s.problema)}</td><td style="${td}">${s.dias} dia(s)</td><td style="${td}">${esc(s.responsavel || "—")}</td></tr>`).join(""))}` : ""}
${r.ignorados.length ? `<p style="margin:0 0 10px;color:#4b5563;font-size:12px"><b>Não alterados (${r.ignorados.length}):</b> ${[...ignPorMotivo.entries()].map(([m, n]) => esc(m) + " (" + n + ")").join("; ")}.</p>` : ""}
<p style="color:#6b7280;font-size:11px">Tudo que o agente grava fica registrado (antes e depois) na auditoria do Portal e pode ser desfeito card a card.</p></div>`;
    return { assunto: `Agente PCI — resumo do dia: ${r.gravados.length} classificado(s), ${r.duvidas.length} em dúvida${r.blindados.length ? ", " + r.blindados.length + " blindado(s)" : ""}${dataBr ? " — " + dataBr : ""}`, html, contagem: { semCnpj: semCnpj.length, gravados: r.gravados.length, duvidas: r.duvidas.length, blindados: r.blindados.length, resolvidos: r.resolvidosManual.length, ignorados: r.ignorados.length, falhas: r.falhas.length } };
}

// PLANILHA com o detalhe completo (anexo do resumo). Devolve um Buffer .xlsx.
async function gerarPlanilhaResumo(linhas, { semCnpj = [], dataBr = "" } = {}) {
    const ExcelJS = require("exceljs");
    const r = resumir(linhas);
    const wb = new ExcelJS.Workbook();
    const aba = (nome, cols, rows, linkCol = null) => {
        const w = wb.addWorksheet(nome);
        w.columns = cols.map(([h, wd]) => ({ header: h, width: wd }));
        rows.forEach(x => { const row = w.addRow(x.map(v => (v && v.hyperlink ? { text: v.text, hyperlink: v.hyperlink } : v))); row.alignment = { vertical: "top", wrapText: true }; row.eachCell(c => { if (c.value && c.value.hyperlink) c.font = { color: { argb: "FF0563C1" }, underline: true }; }); });
        w.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } }; w.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D327B" } };
        w.views = [{ state: "frozen", ySplit: 1 }]; if (rows.length) w.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
        return w;
    };
    const L = id => ({ text: "Abrir card", hyperlink: link(id) });
    const tipo = c => (c.de ? "Alterou" : "Preencheu");
    // 1) todas as alterações, campo a campo
    const alt = [];
    for (const g of r.gravados) for (const c of g.campos) alt.push([hora(g.hora), g.titulo, L(g.cardId), "Classificou", c.rotulo, tipo(c), c.de || "", c.para == null ? "" : c.para]);
    for (const b of r.blindados) for (const c of b.campos) alt.push([hora(b.hora), b.titulo, L(b.cardId), "Blindou", c.rotulo, tipo(c), c.de || "", c.para == null ? "" : c.para]);
    aba("Alterações", [["Hora", 14], ["Card", 40], ["Link", 14], ["Ação", 12], ["Campo", 22], ["Tipo", 12], ["Antes", 32], ["Depois", 36]], alt);
    // 2) matriz card x campo
    aba("Cards x campos", [["Card", 40], ["Link", 14], ["Ação", 12], ...COLUNAS.map(c => [c[1], 12])],
        [...r.gravados.map(g => [g.titulo, L(g.cardId), "Classificou", ...COLUNAS.map(([k]) => ({ preencheu: "Preencheu", alterou: "Alterou" }[marca(g.campos, k)] || "Não"))]),
         ...r.blindados.map(b => [b.titulo, L(b.cardId), "Blindou", ...COLUNAS.map(([k]) => ({ preencheu: "Preencheu", alterou: "Alterou" }[marca(b.campos, k)] || "Não"))])]);
    aba("Em dúvida", [["Card", 40], ["Link", 14], ["Motivos", 70], ["PCI do card", 14], ["Sugestão (não aplicada)", 30]], r.duvidas.map(d => [d.titulo, L(d.cardId), d.motivos.join("; "), d.pciAtual || "", d.sugestao || ""]));
    aba("Blindados", [["Card", 40], ["Link", 14], ["Revenda", 24], ["Representante", 22], ["Card da revenda", 14], ["Motivo", 60], ["Responsável antes", 24], ["Movido para Perdidos", 14]],
        r.blindados.map(b => [b.titulo, L(b.cardId), (b.blindado || {}).revenda || "", (b.blindado || {}).representante || "", (b.blindado || {}).cardId ? L(b.blindado.cardId) : "", (b.blindado || {}).motivo || "", b.responsavelAtual || "", b.moveu ? "Sim" : "Não"]));
    aba("Sem CNPJ (ação manual)", [["Card", 40], ["Link", 14], ["Problema", 28], ["CNPJ informado", 20], ["Em Lead há (dias)", 12], ["Responsável", 24], ["Contato", 40], ["Origem", 30], ["CNPJ corrigido (preencher)", 26]],
        semCnpj.map(s => [s.titulo, { text: "Abrir card", hyperlink: s.link }, s.problema, s.cnpj, s.dias, s.responsavel, s.contato, s.origem, ""]));
    aba("Resolvidos à mão", [["Card", 40], ["Link", 14]], r.resolvidosManual.map(x => [x.titulo, L(x.cardId)]));
    aba("Não alterados", [["Card", 40], ["Link", 14], ["Motivo", 70]], r.ignorados.map(x => [x.titulo, L(x.cardId), x.motivo]));
    aba("Falhas", [["Card", 40], ["Link", 14], ["Campo", 22], ["Erro", 60]], r.falhas.map(f => [f.titulo, L(f.cardId), f.rotulo || f.campo, f.erro]));
    return Buffer.from(await wb.xlsx.writeBuffer());
}

// AVISO AO REPRESENTANTE (André, 01/12/2026): um e-mail por representante por dia, no mesmo horário do resumo, com os clientes que tentaram comprar direto da Boxer e foram
// encaminhados à revenda dele (leads blindados). Só vai para o representante (não para marketing/Lucas; eles veem a seção "Blindados" do resumo).
const semAc = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

function montarEmailRepresentante(rep, itens, { dataBr = "" } = {}) {
    const td = "padding:6px 8px;border-bottom:1px solid #e5e7eb;vertical-align:top";
    const linhas = itens.map(i => {
        const l = i.lead || {}, b = i.blindado || {};
        const det = [l.cnpj && "CNPJ " + l.cnpj, [l.cidade, l.estado].filter(Boolean).join("/"), l.contato, l.telefone, l.email].filter(Boolean).map(esc).join(" · ");
        const pediu = [l.maquina, l.aplicacao, l.interesse].filter(Boolean).map(x => esc(String(x).slice(0, 220))).join("<br>");
        return '<tr><td style="' + td + '"><a href="' + link(i.cardId) + '">' + esc(i.titulo) + "</a><br>" + det + '</td><td style="' + td + '">' + (pediu || "—") + '</td><td style="' + td + '">' + esc(b.revenda || "—") + (b.cardId ? ' — <a href="' + link(b.cardId) + '">card da revenda</a>' : "") + "</td></tr>";
    }).join("");
    return {
        assunto: "Lead(s) que tentaram comprar direto da Boxer foram encaminhados à sua revenda" + (dataBr ? " — " + dataBr : ""),
        html: '<div style="font-family:Arial,sans-serif;font-size:14px;max-width:900px"><p>Olá, ' + esc(rep) + '.</p><p>Os clientes abaixo procuraram a Boxer para comprar direto. Por política comercial a Boxer não vende ao consumidor final: eles já são atendidos por uma revenda BMAX/BPartner e foram <b>encaminhados a ela</b>. Vale acompanhar com a revenda.</p><table style="border-collapse:collapse;width:100%"><tr style="background:#1d327b;color:#fff"><th align="left" style="padding:6px 8px">Cliente</th><th align="left" style="padding:6px 8px">O que pediu</th><th align="left" style="padding:6px 8px">Revenda que atende</th></tr>' + linhas + "</table></div>",
    };
}

async function emailsDosRepresentantes() {
    const { sbSistemasService } = require("../config/supabaseSistemas");
    const rows = await sbSistemasService("/comercial_representantes_bmax?select=nome,email,ativo");
    return new Map((Array.isArray(rows) ? rows : []).filter(r => r.email && r.ativo !== false).map(r => [semAc(r.nome), r.email]));
}

async function enviarAvisosRepresentantes({ linhas, enviarEmail, emails = null, dataBr = "" } = {}) {
    const porRep = new Map();
    for (const l of linhas) {
        if (l.action !== "agente_pci_blindou") continue;
        const m = meta(l.metadata); if (m.reanalisadoSemMudanca) continue;
        const rep = m.blindado && m.blindado.representante; if (!rep) continue;
        if (!porRep.has(rep)) porRep.set(rep, new Map());
        porRep.get(rep).set(String(l.entity_id), { cardId: l.entity_id, titulo: m.titulo || l.entity_id, lead: m.lead || {}, blindado: m.blindado || {} });   // um card = um item
    }
    if (!porRep.size) return { enviados: 0, semEmail: [] };
    const mapa = emails || await emailsDosRepresentantes();
    let enviados = 0; const semEmail = [];
    for (const [rep, itensMap] of porRep) {
        const para = mapa.get(semAc(rep));
        if (!para) { semEmail.push(rep); continue; }
        const mail = montarEmailRepresentante(rep, [...itensMap.values()], { dataBr });
        const ok = await enviarEmail([para], mail.assunto, mail.html);
        if (ok !== false) enviados++;
    }
    return { enviados, semEmail };
}

// dia: "anterior" (padrão, o resumo das 06h) ou "hoje" (resumo parcial do dia corrente, sob demanda). O aviso aos representantes só vai no resumo das 06h.
async function enviarResumoDiario({ sequelize, enviarEmail, agora = new Date(), dia = "anterior", para: paraManual = null, emailsReps = null, desde = null, soMontar = false, excluir = [] } = {}) {
    const { QueryTypes } = require("sequelize");
    const ref = dia === "hoje" ? agora : new Date(agora.getTime() - 86400000);
    const linhas = await sequelize.query(`SELECT action, entity_id, status, metadata, "createdAt" FROM "AuditLogs" WHERE action LIKE 'agente\\_pci\\_%' ESCAPE '\\' AND action <> 'agente_pci_desfez' AND ("createdAt" AT TIME ZONE 'America/Sao_Paulo')::date = (CAST(:ref AS timestamptz) AT TIME ZONE 'America/Sao_Paulo')::date AND (CAST(:desde AS timestamptz) IS NULL OR "createdAt" >= CAST(:desde AS timestamptz)) ORDER BY "createdAt"`, { replacements: { ref: ref.toISOString(), desde }, type: QueryTypes.SELECT });
    const dataBr = ref.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
    let semCnpj = []; try { semCnpj = await listarLeadsSemCnpj(sequelize, { agora }); } catch (_) { /* a lista é complementar */ }
    const rotulo = dataBr + (dia === "hoje" ? " (parcial de hoje)" : "");
    const mail = montarEmailResumo(linhas, { semCnpj, dataBr: rotulo, limiteDia: Number(process.env.AGENTE_PCI_LIMITE_DIA) || 50 });
    let resultado = { enviado: false, motivo: "sem atividade no dia anterior" };
    if (mail) {
        const para = paraManual || (process.env.AGENTE_PCI_EMAIL_RESUMO ? process.env.AGENTE_PCI_EMAIL_RESUMO.split(",").map(s => s.trim()).filter(Boolean) : DESTINATARIOS_RESUMO);
        let anexos = [];
        try { anexos = [{ filename: `Agente_PCI_detalhe_${dataBr.replace(/\//g, "-")}.xlsx`, content: await gerarPlanilhaResumo(linhas, { semCnpj, dataBr: rotulo }) }]; } catch (e) { /* sem planilha o e-mail ainda sai */ }
        // E-MAIL ÚNICO (15/12/2026): soMontar devolve o conteúdo sem enviar (o auditor o inclui no e-mail dele); excluir tira quem já recebe o resumo no e-mail do auditor.
        if (soMontar) return { enviado: false, montado: { assunto: mail.assunto, html: mail.html, anexos, contagem: mail.contagem, dataBr: rotulo } };
        const excl = new Set((excluir || []).map(a => String(a).trim().toLowerCase()));
        const destinos = para.filter(a => !excl.has(String(a).trim().toLowerCase()));
        if (!destinos.length) resultado = { enviado: false, motivo: "o resumo já vai no e-mail do auditor", ...mail.contagem };
        else {
            const ok = await enviarEmail(destinos, mail.assunto, mail.html, anexos.length ? { anexos } : {});
            resultado = { enviado: ok !== false, para: destinos, planilha: anexos.length > 0, ...mail.contagem };
        }
    }
    if (soMontar) return { enviado: false, montado: null, motivo: resultado.motivo };
    if (dia !== "hoje") {
        try { resultado.representantes = await enviarAvisosRepresentantes({ linhas, enviarEmail, emails: emailsReps, dataBr }); }
        catch (e) { resultado.representantes = { erro: String(e.message || e).slice(0, 160) }; }
    }
    return resultado;
}


// E-MAIL ÚNICO (15/12/2026). Endereços de EMAIL_AUDITOR (separados por vírgula, ponto e vírgula ou espaço), em minúsculas.
function emailsDoAuditor(env = process.env) { return String(env.EMAIL_AUDITOR || "").split(/[;,\s]+/).map(s => s.trim().toLowerCase()).filter(Boolean); }
// E-mail único ligado? (AGENTE_EMAIL_UNICO=ligado). Desligado (padrão): o resumo do Agente PCI e o e-mail do auditor seguem separados, como antes.
function emailUnicoLigado(env = process.env) { return String(env.AGENTE_EMAIL_UNICO || "").trim().toLowerCase() === "ligado"; }
// Coloca o resumo do Agente PCI (montado por enviarResumoDiario({ soMontar: true })) no fim do HTML do e-mail do auditor, como uma seção.
function incluirNoEmailDoAuditor(htmlAuditor, montado) {
    if (!montado || !montado.html) return htmlAuditor;
    const miolo = String(montado.html).replace(/^[\s\S]*?<body[^>]*>/i, "").replace(/<\/body>[\s\S]*$/i, "").replace(/<\/?html[^>]*>/gi, "");
    const secao = `<hr style="margin:28px 0;border:0;border-top:2px solid #ccc"><h2 style="font-family:Arial,sans-serif;font-size:18px">Agente PCI: resumo de ${esc(montado.dataBr || "ontem")}</h2>${miolo}`;
    return /<\/body>/i.test(htmlAuditor) ? String(htmlAuditor).replace(/<\/body>/i, secao + "</body>") : String(htmlAuditor) + secao;
}
module.exports = { emailsDoAuditor, emailUnicoLigado, incluirNoEmailDoAuditor, gerarPlanilhaResumo, listarLeadsSemCnpj, cnpjValido, montarEmailRepresentante, enviarAvisosRepresentantes, DESTINATARIOS_RESUMO, resumir, montarEmailResumo, enviarResumoDiario };
