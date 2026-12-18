---
name: project-bmax-agente-unico-estado-2026-12-17
description: ESTADO ATUAL (17/12/2026) do agente BMax (auditor + Agente PCI como um só): peças, agenda, regras fixas (janela, Perdidos, funis, marco 03/12), valor do card = pedido sem frete, modos, limites, o que aconteceu de errado e foi corrigido. Ler antes de mexer no agente.
metadata:
  type: project
---

# Agente BMax (auditor + Agente PCI): estado em 17/12/2026

Para o André é **um agente só** ("o agente"). No código seguem dois módulos com logs separados: auditor (`auditor.service.js` + `auditorCorrecoes.service.js`, tabelas `bmax_auditoria_*`) e Agente PCI (`motorPciRunner` + `motorPciAgente`, `AuditLogs agente_pci_*`). Entrada única: `agenteUnico.service.js`. Manual de operação para quem conduz o trabalho: `MANUAL_OPERACAO_AGENTE.md` (raiz do repo).

## Peças e agenda
- Auditor: crons 09:00 e 16:00 UTC (06h e 13h Brasília), **só dia útil** (`vercel.json` `1-5`). Relatório único "BMAX - Relatório do agente" (manhã: correções + seção Agente PCI + casos; tarde: só se houver novo/correção). Segunda cobre sex-dom na seção do Agente PCI. Feriado em dia de semana ainda gera relatório (não tratado).
- Agente PCI: a cada 10 min via despachante (cards novos em Lead / Em contato; só card com CNPJ de 14 dígitos). Despachante recupera rodada perdida pela Vercel (não em sáb/dom).
- Fora do agente de propósito: robôs de dinheiro (comissões, cashback, cheques), syncs, aviso aos representantes (cron `agente-pci-resumo`, a reconstruir), robôs de prazo ainda não movidos (`status-x-etapa`, `pci12-followup` usam `rd.leads` legado).
- Modos: `AGENTE_MODO` (opcional, manda nas outras), `AGENTE_PCI_MODO`, `AUDITOR_CORRECOES`; `AGENTE_MODO` ainda não criada na Vercel.
- Limites por rodada: 40 correções, 15 vendas (rodízio 6h), 60 espelhos de CEP, 20 representantes BMAX; Agente PCI 20 por ciclo / 50 por dia.

## Regras fixas (decisão do André, não relaxar)
1. **Janela:** card criado ≥ 01/05/2026 (`Data de criação (RD)`, senão `created_at` do Pipefy) OU vendido com fechamento ≥ 01/09/2026. Fora dela nada é gravado, mesmo com dado faltando. Trava geral em `auditorCorrecoes.rodar` (`dentroDaJanelaPortal`, wrapper `barrar` nas escritas do Pipefy); o laço principal também pula o fora-da-janela.
2. **Perdidos** ("Perdidos | Sem Perfil"): intocável, qualquer data ("se ele está lá, já é o fim").
3. **Marco 03/12/2026:** venda anterior só alerta/proposta; campo VAZIO pode ser preenchido.
4. **Funil por etiqueta** (`tipoFunil`): Indústria = "RD: Indústria" (Qualificado, Meta Ads, Lead antigo KB, Via IA, ⚠ Incompleto, 12A são etiquetas de apoio). Só RD: Revenda / RD: BMAX → o agente completa CEP (2 campos), cidade, estado, CNPJ, interesse, etiqueta, responsável, representante; **nunca** PCI, segmento, revenda/loja, classe, valor, ZEN, aviso do Agente PCI, ⚠ Incompleto. Duas etiquetas de funil = Indústria e apaga a extra (`limparFunilDuplo`). Agente PCI ignora cards só-Revenda/BMAX.
5. **Responsável/representante de revenda:** Cristina se município "Interno - Cris"; André quando há representante; nunca "Sem representante" em lead de revenda. RD: BMAX: representante da negociação do Portal, senão o do Motor para a revenda; só preenche vazio/"Sem representante".
6. **Valor do card = total do PEDIDO do ZEN, sem frete, ao centavo** (alerta `venda_valor_exato`, tema 27). Nota liga por CNPJ + ±30 dias + 1% (só para achar a venda). Desde 16/12 (d5a0fdd… commit "valor exato usa o pedido"): quando uma nota única cobre o pedido inteiro, o esperado é sempre o pedido, mesmo se o card estiver com o total da NF. ATUALIZADO 18/12/2026 (André): o agente CORRIGE o Valor total quando a diferença para o ZEN é até 1% e há UMA nota ligada (valor antigo fica em `bmax_auditoria_correcoes` para desfazer; comissão recalculada pelo Portal), e troca a Classe preenchida pela classe do preço da nota (tabela Boxer) e a Máquina "Outro" pela opção do item da NF (`corrigirPelaNotaDoZen`). Mês da NF x fechamento continua com o time. Valor total só é alterado por esse caminho.
6b. **Nota x fechamento: 30 dias, regra fechada (André, 17/12).** Não aceitar nota citada no card fora da janela; o time corrige a data de fechamento. Preenchimento correto vale mais que flexibilizar a regra.
7. Nunca: trocar classe de preço preenchida; mexer em saldo/extrato/cashback; tocar cards da Cristina e os 155 leads "RD: Revenda" em Negociação; buscar mais nada no RD Station.

## O que deu errado e foi corrigido (aprender com isso)
- 14–15/12: espelho de CEP sem filtro de janela + exceção "CEP vazio em venda antiga" → 521 edições em 487 cards fora da janela (234 de 2025). Revertido no Pipefy com releitura (517+4), marcadas `desfeito_em`; 4 cards do Agente PCI revertidos via `AuditLogs.desfazer`. Lição: **toda regra nova de gravação precisa de filtro de janela, Perdidos e funil**; janela é a data de criação do card, não a data da gravação.
- 16/12: laço principal olhava cards fora da janela e a trava os barrava (30 erros no relatório + cota gasta). Corrigido em eaf3038.
- 16/12: card Ambipar (CNPJ 08143344000161): o CNPJ estava ligado; na tela do ZEN o cliente aparece com nome fantasia "Arplast Reciclagem". O gap real era o frete (card = NF 3.148,70, pedido 2.998,70, sem alerta) → corrigido (valor exato).

## Números de referência (15–16/12)
Pipefy 7.823 cards (6.350 Perdidos, 758 Venda Efetiva, ~715 em andamento). Rodada de 16/12 manhã (exec 40, 170 s): 88 achados abertos, 57 correções, 0 fora da janela/Perdidos. 422 cards da janela com os dois CEPs ("lote 15/12"). Suíte de testes: 52 suítes, 764 testes.

## Conferir
- Rodada das 13h e das 06h seguintes: sem erro "fora da janela do Portal"; tema 27 com 1479801338 (Ambipar), 1479806840 e 1479805970; representante dos RD: BMAX; um único e-mail.
- Fim de semana 19–20/12 sem e-mail; segunda 21/12 com seção do Agente PCI de 18–20/12.
- **Caso aberto:** card 1479806336 (PLANALTO ESTRUTURA METALICA, R$ 41.718, vendido 14/10, CNPJ 68.551.242/0001-07): vínculo parado em 09/12 como "sem_nota" para CNPJ antigo (20.271.402/0001-38, Fjvr Serralheria), nenhuma nota dos dois CNPJs no ZEN guardado e sem achado aberto; investigar por que saiu da conferência.

**Why:** o André precisa que qualquer pessoa conduza o agente sem reconstruir o contexto, e que o erro de janela de 15/12 não se repita.
**How to apply:** ao mudar o agente, ler este arquivo, `MANUAL_OPERACAO_AGENTE.md` e `project_bmax_pendencias_atuais.md`; ao concluir algo, registrar aqui só o que muda regra ou estado.

- **Classe de preço usa SÓ a tabela Boxer (André, 18/12/2026):** "nunca é preço da tabela revenda quando falamos do Portal BMax" (tabela de preços 2, página tabela-de-precos-2027-v2.html?t=2). classePrecoNota.service.js ignora o segmento Revenda (SEGMENTOS = ["Boxer"]). Regras de borda do André: preço abaixo da Classe 1 → Classe 1; entre duas classes → a mais próxima; acima da Classe 6 → Classe 6 (aplicadas à mão em 18/12 nas vendas da janela; o agente ainda não as aplica sozinho).
