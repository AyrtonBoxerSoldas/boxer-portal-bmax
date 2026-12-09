-- 09/12/2026 (André): o vendedor técnico do Motor passa a vir do MUNICÍPIO (planilha IBGE de 30/11), não do DDD. Banco: Supabase boxer-sistemas.
ALTER TABLE public.comercial_bmax_cobertura
    ADD COLUMN IF NOT EXISTS vendedor_tecnico text,
    ADD COLUMN IF NOT EXISTS tecnico_aplicacao text,
    ADD COLUMN IF NOT EXISTS responsavel_comercial text;
-- Os valores vêm de src/data/ibge_area_vendedores_2026-11-30.json: rode `node scripts/gerar-sql-area-vendedores.js > saida.sql` e aplique saida.sql
-- (supabase db query --linked --file saida.sql, com o projeto boxer-sistemas linkado). Recarregar é seguro: só faz UPDATE por ibge_codigo.
