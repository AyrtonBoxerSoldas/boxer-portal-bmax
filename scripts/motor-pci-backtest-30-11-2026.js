// BACKTEST DO MOTOR PCI NO SERVIDOR (modo sombra, SOMENTE LEITURA): roda o motor em cards reais do cache do Portal e compara com o que o card tem hoje.
// Não escreve no Pipefy nem no banco. Uso: node scripts/motor-pci-backtest-30-11-2026.js [saida.xlsx]
require("dotenv").config({ quiet: true });
const fs = require("fs");
const path = require("path");
const ExcelJS = require("exceljs");
const { sequelize } = require("../src/database");
const { QueryTypes } = require("sequelize");
const D = require("../src/services/motorPciDados.service");

const SAIDA = process.argv[2] || path.join(__dirname, "..", "..", "Documentação", "Motor_PCI_backtest_modo_sombra_30-11-2026.xlsx");
const semAcento = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const norm = s => semAcento(s).replace(/\b(ltda|me|eireli|epp|sa|s a)\b/g, "").trim();
const codigoPci = txt => { const m = String(txt || "").match(/(\d+)\s*([ab])?/i); return m ? { codigo: Number(m[1]), sufixo: (m[2] || "").toLowerCase() } : null; };
const PAUSA = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const q = s => sequelize.query(s, { type: QueryTypes.SELECT });
  const campo = id => `NULLIF(btrim(jsonb_path_query_first(card, '$.fields[*] ? (@.field.id == "${id}").value') #>> '{}', '[]" '), '')`;
  const base = `FROM bmax_pipefy_cache_cards WHERE pipe = 'CRM BOXER SOLDAS' AND length(regexp_replace(COALESCE(${campo("cnpj")}, ''), '\\D', '', 'g')) = 14`;
  // A) cards já trabalhados (fora da etapa Lead), com PCI de 1 a 12, da Indústria, desde maio: o "gabarito" que as pessoas deixaram
  const A = await q(`SELECT card ${base} AND card->'current_phase'->>'name' <> 'Lead' AND card->'labels' @> '[{"name":"RD: Indústria"}]'::jsonb AND ${campo("perfil_pci")} ~ '^PCI (1|2|3|4|5|6|7|8|9|10|11|12)[ab]?$' AND (card->>'created_at')::timestamptz >= '2026-05-01' ORDER BY md5(card_id) LIMIT 45`);
  // B) cards na etapa Lead que JÁ têm PCI (preenchido pelo SDR-IA ou por pessoa)
  const B = await q(`SELECT card ${base} AND card->'current_phase'->>'name' = 'Lead' AND ${campo("perfil_pci")} IS NOT NULL ORDER BY md5(card_id) LIMIT 30`);
  // C) cards na etapa Lead SEM PCI, os que o agente teria de atender
  const Cc = await q(`SELECT card ${base} AND card->'current_phase'->>'name' = 'Lead' AND ${campo("perfil_pci")} IS NULL ORDER BY (card->>'created_at') DESC LIMIT 45`);
  const lotes = [["A: já trabalhado (gabarito)", A], ["B: Lead com PCI", B], ["C: Lead sem PCI", Cc]];
  console.log("cards por grupo:", lotes.map(([n, l]) => n + " = " + l.length).join(" | "));

  const papeis = new Map((await q(`SELECT DISTINCT ON (regexp_replace(n.cnpj, '\\D', '', 'g')) regexp_replace(n.cnpj, '\\D', '', 'g') AS cnpj, u.role, n.revenda FROM "Negociacoes" n JOIN "Users" u ON u.id = n.user_id ORDER BY regexp_replace(n.cnpj, '\\D', '', 'g'), n."createdAt" DESC`)).map(r => [r.cnpj, { papel: r.role, revenda: r.revenda }]));
  const ctx = await D.carregarContexto();
  console.log(`contexto: ${ctx.revendas.length} revendas (${ctx.revendas.filter(r => r.ativo && r.lat != null).length} ativas com coordenadas), cobertura ${ctx.coberturaPorIbge.size} municípios, raio ${ctx.cfg.raio} km, corte R$ ${ctx.cfg.nfCorte}`);

  const linhas = [];
  for (const [grupo, lista] of lotes) {
    for (const { card } of lista) {
      const cnpj = String((card.fields.find(f => f.field.id === "cnpj") || {}).value || "").replace(/\D/g, "");
      let a;
      try { const neg = papeis.get(cnpj) || {}; const ctxCard = { ...ctx, revendas: ctx.revendas.filter(r => !r.criado_em || String(r.criado_em).slice(0, 10) <= String(card.created_at).slice(0, 10)) }; a = await D.analisarCard(card, ctxCard, { negociacaoPapel: neg.papel || null, negociacaoRevenda: neg.revenda || null }); } catch (e) { a = { erro: e.message, card: D.lerCard(card), resultado: { estado: "erro", faltando: [e.message] }, produto: {}, origem: {}, geo: {} }; }
      const c = a.card, r = a.resultado;
      const atual = codigoPci(c.pci), sug = r.codigo ? { codigo: r.codigo } : null;
      let veredito;
      if (r.estado === "nao_se_aplica") veredito = "fora do alcance (lead de revenda)";
      else if (r.estado === "duvida") veredito = "dúvida (PCI vazio + aviso)";
      else if (r.estado === "erro") veredito = "erro";
      else if (r.confianca === "baixa") veredito = "SUGESTÃO de baixa confiança (não gravaria; avisa)";
      else if (!atual) veredito = "PREENCHERIA (card sem PCI)";
      else veredito = atual.codigo === sug.codigo ? "IGUAL ao card" : "DIFERENTE do card";
      const revSug = r.revenda ? r.revenda.nome : "Sem revenda";
      const repSug = r.representante || "Sem representante";
      const revAtualOk = c.revenda ? (norm(c.revenda) === "sem revenda" ? !r.revenda : (r.revenda ? (norm(c.revenda).includes(norm(revSug)) || norm(revSug).includes(norm(c.revenda))) : false)) : null;
      const repAtualOk = c.representante ? (norm(c.representante) === "sem representante" ? !r.representante : (r.representante ? ctx.aliasRep.get(norm(c.representante)) === r.representante || norm(c.representante) === norm(r.representante) : false)) : null;
      linhas.push({
        grupo, veredito, cliente: c.titulo, fase: c.fase, etiquetas: c.etiquetas.join(", "), pciAtual: c.pci || "", pciSugerido: r.pci || "", produto: a.produto && a.produto.produto || "", segmentoAtual: c.segmento || "", segmentoSugerido: r.segmentoSugerido || "", fonteProduto: a.produto ? [a.produto.fonte, a.produto.confianca && "(" + a.produto.confianca + ")"].filter(Boolean).join(" ") : "", valor: a.valor || "", valorFonte: a.valorFonte || "", confianca: r.confianca || "",
        origem: a.origem && a.origem.origem || "", motivoOrigem: a.origem && a.origem.motivo || "", cidadeUf: [a.geo && a.geo.cidade, a.geo && a.geo.uf].filter(Boolean).join("/"), precisao: a.geo && a.geo.precisao || "",
        revendaAtual: c.revenda || "", revendaSugerida: r.revenda ? `${revSug} (${r.revenda.classe}, ${r.revenda.km} km)` : (r.estado === "definido" ? "Sem revenda" : ""), revendaConfere: revAtualOk == null ? "" : (revAtualOk ? "sim" : "NÃO"),
        repAtual: c.representante || "", repSugerido: r.estado === "definido" || r.estado === "duvida" ? repSug : "", repConfere: repAtualOk == null ? "" : (repAtualOk ? "sim" : "NÃO"),
        vendedor: a.responsavel && a.responsavel.nome ? a.responsavel.nome : "", responsavelAtual: c.responsavel || "", faltando: (r.faltando || []).join("; "), alertas: (r.alertas || []).join("; "),
        link: `https://app.pipefy.com/open-cards/${c.id}`, id: c.id,
      });
      await PAUSA(300);
    }
    console.log("concluído:", grupo);
  }

  const cont = (g, f) => linhas.filter(l => l.grupo.startsWith(g) && f(l)).length;
  for (const g of ["A", "B", "C"]) {
    const total = cont(g, () => true);
    console.log(`GRUPO ${g}: ${total} cards | IGUAL ${cont(g, l => l.veredito.startsWith("IGUAL"))} | DIFERENTE ${cont(g, l => l.veredito.startsWith("DIFERENTE"))} | PREENCHERIA ${cont(g, l => l.veredito.startsWith("PREENCHERIA"))} | dúvida ${cont(g, l => l.veredito.startsWith("dúvida"))} | fora do alcance ${cont(g, l => l.veredito.startsWith("fora"))} | erro ${cont(g, l => l.veredito === "erro")}`);
  }
  const wb = new ExcelJS.Workbook();
  const cols = [["Grupo", "grupo", 24], ["Veredito do motor", "veredito", 28], ["Cliente", "cliente", 34], ["Fase", "fase", 14], ["Etiquetas", "etiquetas", 22], ["PCI hoje", "pciAtual", 9], ["PCI sugerido", "pciSugerido", 11], ["Produto", "produto", 9], ["Segmento hoje", "segmentoAtual", 12], ["Segmento sugerido", "segmentoSugerido", 14], ["De onde veio o produto", "fonteProduto", 22], ["Valor (R$)", "valor", 12], ["De onde veio o valor", "valorFonte", 34], ["Confiança", "confianca", 10],
    ["Origem", "origem", 9], ["Por quê", "motivoOrigem", 28], ["Cidade/UF", "cidadeUf", 20], ["Precisão da posição", "precisao", 10], ["Revenda hoje", "revendaAtual", 22], ["Revenda sugerida", "revendaSugerida", 30], ["Revenda confere?", "revendaConfere", 10],
    ["Representante hoje", "repAtual", 18], ["Representante sugerido", "repSugerido", 18], ["Representante confere?", "repConfere", 10], ["Responsável hoje", "responsavelAtual", 22], ["Responsável sugerido", "vendedor", 18], ["O que falta (dúvida)", "faltando", 50], ["Alertas", "alertas", 50], ["Abrir no Pipefy", "link", 14]];
  const ws = wb.addWorksheet("Backtest");
  ws.columns = cols.map(([header, key, width]) => ({ header, key, width }));
  for (const l of linhas) { const row = ws.addRow(l); row.getCell("link").value = { text: "abrir card", hyperlink: l.link }; if (l.veredito.startsWith("DIFERENTE")) row.eachCell(c => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFE0E0" } }; }); if (l.veredito.startsWith("PREENCHERIA")) row.eachCell(c => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2F5E2" } }; }); }
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } }; ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D327B" } }; ws.views = [{ state: "frozen", ySplit: 1, xSplit: 3 }]; ws.autoFilter = { from: "A1", to: ws.getRow(1).getCell(cols.length).address };
  await wb.xlsx.writeFile(SAIDA);
  fs.writeFileSync(path.join(__dirname, "..", "..", "Documentação", "Motor_PCI_backtest_30-11-2026.json"), JSON.stringify(linhas, null, 1));
  console.log("planilha:", SAIDA);
  process.exit(0);
})().catch(e => { console.error("ERRO", e.message, e.stack && e.stack.split("\n")[1]); process.exit(1); });
