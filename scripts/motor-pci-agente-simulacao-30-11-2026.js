// SIMULAÇÃO da etapa 2 do agente PCI (SOMENTE LEITURA): para os cards da fase Lead, monta o plano de gravação (campos, comentário, etiqueta, e-mail de aviso)
// e gera planilha + prévia do e-mail + log de "desfazer". NÃO escreve no Pipefy, NÃO envia e-mail, NÃO grava no banco.
// Uso: node scripts/motor-pci-agente-simulacao-30-11-2026.js [limite=60]
require("dotenv").config({ quiet: true });
process.env.CRM_PROVIDER = "pipefy";
const fs = require("fs");
const path = require("path");
const ExcelJS = require("exceljs");
const { sequelize } = require("../src/database");
const { QueryTypes } = require("sequelize");
const D = require("../src/services/motorPciDados.service");
const A = require("../src/services/motorPciAgente.service");

const LIMITE = Number(process.argv[2]) || 60;
const DOC = path.join(__dirname, "..", "..", "Documentação");
const PAUSA = ms => new Promise(r => setTimeout(r, ms));

async function opcoesDoPipefy() {
    const tk = process.env.PIPEFY_TOKEN_ADMIN;
    const r = await (await fetch("https://api.pipefy.com/graphql", { method: "POST", headers: { Authorization: "Bearer " + tk, "Content-Type": "application/json" }, body: JSON.stringify({ query: "{ pipe(id: 307242360) { start_form_fields { id options } } }" }) })).json();
    const f = id => ((r.data.pipe.start_form_fields.find(x => x.id === id) || {}).options) || [];
    return { pci: f("perfil_pci"), revenda: f("revenda_loja"), representante: f("representante"), estado: f("estado"), segmento: f("segmento_de_produto"), classe: f("classe_de_pre_o") };
}

(async () => {
    const q = s => sequelize.query(s, { type: QueryTypes.SELECT });
    const cards = await q(`SELECT card FROM bmax_pipefy_cache_cards WHERE pipe = 'CRM BOXER SOLDAS' AND card->'current_phase'->>'name' = 'Lead' AND length(regexp_replace(COALESCE(NULLIF(btrim(jsonb_path_query_first(card, '$.fields[*] ? (@.field.id == "cnpj").value') #>> '{}', '[]" '), ''), ''), '\\D', '', 'g')) = 14 ORDER BY md5(card_id) LIMIT ${LIMITE}`);
    const papeis = new Map((await q(`SELECT DISTINCT ON (regexp_replace(n.cnpj, '\\D', '', 'g')) regexp_replace(n.cnpj, '\\D', '', 'g') AS cnpj, u.role, n.revenda FROM "Negociacoes" n JOIN "Users" u ON u.id = n.user_id ORDER BY regexp_replace(n.cnpj, '\\D', '', 'g'), n."createdAt" DESC`)).map(r => [r.cnpj, { papel: r.role, revenda: r.revenda }]));
    const ctx = await D.carregarContexto();
    const opcoes = await opcoesDoPipefy();
    console.log(`cards Lead analisados: ${cards.length} | opções Pipefy: revendas ${opcoes.revenda.length}, representantes ${opcoes.representante.length}`);

    const planos = [];
    for (const { card } of cards) {
        const cnpj = String((card.fields.find(f => f.field.id === "cnpj") || {}).value || "").replace(/\D/g, "");
        const neg = papeis.get(cnpj) || {};
        const ctxCard = { ...ctx, revendas: ctx.revendas.filter(r => !r.criado_em || String(r.criado_em).slice(0, 10) <= String(card.created_at).slice(0, 10)) };
        try { const a = await D.analisarCard(card, ctxCard, { negociacaoPapel: neg.papel || null, negociacaoRevenda: neg.revenda || null }); planos.push(A.montarPlano(a, opcoes, { goLive: "2026-11-30" })); }
        catch (e) { planos.push({ cardId: String(card.id), titulo: card.title, link: A.linkDoCard(card.id), acao: "ignorar", motivo: "erro: " + e.message, campos: [] }); }
        await PAUSA(300);
    }

    const cont = a => planos.filter(p => p.acao === a).length;
    const resumo = { gravar: cont("gravar"), avisar: cont("avisar"), sem_mudanca: cont("sem_mudanca"), ignorar: cont("ignorar") };
    console.log("RESUMO:", resumo);

    const wb = new ExcelJS.Workbook();
    const aba = (nome, cols, rows) => { const w = wb.addWorksheet(nome); w.columns = cols.map(([h, k, wd]) => ({ header: h, key: k, width: wd })); rows.forEach(r => w.addRow(r)); w.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } }; w.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D327B" } }; w.views = [{ state: "frozen", ySplit: 1 }]; return w; };
    aba("Resumo", [["O que o agente faria", "k", 46], ["Cards", "v", 10]], [
        { k: "GRAVAR campos (classificação confiável)", v: resumo.gravar }, { k: "AVISAR (PCI vazio + etiqueta ⚠ Incompleto + e-mail)", v: resumo.avisar },
        { k: "Sem mudança (card já está certo)", v: resumo.sem_mudanca }, { k: "Ignorar (revenda / outra fase / erro)", v: resumo.ignorar }]);
    aba("Plano por card", [["Card", "titulo", 40], ["Ação", "acao", 12], ["Link", "link", 46], ["Campo", "rotulo", 22], ["Hoje", "de", 30], ["Passaria a ser", "para", 34], ["Obs.", "obs", 50]],
        planos.flatMap(p => p.campos.length ? p.campos.map(c => ({ titulo: p.titulo, acao: p.acao, link: p.link, rotulo: c.rotulo, de: c.de || "(vazio)", para: c.para == null ? "(vazio — avisa)" : c.para, obs: c.observacao || "" }))
            : [{ titulo: p.titulo, acao: p.acao, link: p.link, rotulo: "", de: "", para: "", obs: p.motivo || (p.aviso ? p.aviso.motivos.join("; ") : "") }]));
    aba("Em dúvida (aviso)", [["Card", "titulo", 40], ["Link", "link", 46], ["Motivos", "m", 70], ["Sugestão não aplicada", "s", 40]], planos.filter(p => p.acao === "avisar").map(p => ({ titulo: p.titulo, link: p.link, m: p.aviso.motivos.join("; "), s: p.aviso.sugestao || "" })));
    aba("Comentários", [["Card", "titulo", 40], ["Comentário que seria postado", "c", 110]], planos.filter(p => p.comentario).map(p => ({ titulo: p.titulo, c: p.comentario })));
    const saida = path.join(DOC, "Agente_PCI_etapa2_simulacao_30-11-2026.xlsx");
    await wb.xlsx.writeFile(saida);
    const mail = A.montarEmailAviso(planos, { dataBr: "30/11/2026" });
    if (mail) fs.writeFileSync(path.join(DOC, "Previa_Email_Agente_PCI_30-11-2026.html"), `<p style="font:12px Arial">Para: ${mail.para.join(", ")}<br>Assunto: ${mail.assunto}</p>` + mail.html);
    fs.writeFileSync(path.join(DOC, "Agente_PCI_log_desfazer_SIMULACAO_30-11-2026.json"), JSON.stringify(planos.filter(p => p.acao === "gravar" || p.acao === "avisar").map(p => ({ cardId: p.cardId, titulo: p.titulo, desfazer: p.acao === "gravar" ? p.desfazer : p.campos.map(c => ({ campo: c.campo, valorAnterior: c.de })) })), null, 1));
    console.log("planilha:", saida);
    await sequelize.close();
})().catch(e => { console.error("ERRO", e.message, e.stack && e.stack.split("\n")[1]); process.exit(1); });
