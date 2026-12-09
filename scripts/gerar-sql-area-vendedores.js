// Gera o SQL (UPDATE por município) que carrega vendedor técnico, técnico de aplicação e responsável comercial da planilha IBGE em comercial_bmax_cobertura.
// Uso: node scripts/gerar-sql-area-vendedores.js [arquivo.json] > saida.sql   (padrão: src/data/ibge_area_vendedores_2026-11-30.json)
const path = require("path");
const arq = process.argv[2] || path.join(__dirname, "..", "src", "data", "ibge_area_vendedores_2026-11-30.json");
const dados = require(path.resolve(arq)).data;
const q = v => (v == null || v === "" ? "NULL" : "'" + String(v).replace(/'/g, "''") + "'");
const TAM = 500;
const out = ["BEGIN;"];
for (let i = 0; i < dados.length; i += TAM) {
    const valores = dados.slice(i, i + TAM).map(d => `(${q(d.ibge)}, ${q(d.vendedorTecnico)}, ${q(d.tecnicoAplicacao)}, ${q(d.comercial)})`).join(",\n");
    out.push(`UPDATE public.comercial_bmax_cobertura c SET vendedor_tecnico = v.vt, tecnico_aplicacao = v.ta, responsavel_comercial = v.rc
  FROM (VALUES\n${valores}) AS v(ibge, vt, ta, rc) WHERE c.ibge_codigo = v.ibge;`);
}
out.push("COMMIT;");
console.log(out.join("\n"));
