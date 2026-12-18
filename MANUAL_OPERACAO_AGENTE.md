# Manual de operação do agente BMax (auditor + Agente PCI)

Atualizado em 17/12/2026. Para quem vai conduzir o trabalho diário do agente, com ou sem programar. O detalhe técnico está em `DOCUMENTACAO_TECNICA.md` e a memória do projeto em `.claude/memory/` (comece por `project_bmax_agente_unico_estado_2026_12_17.md` e `project_bmax_pendencias_atuais.md`).

## 1. O que é o agente

Um conjunto de rotinas dentro do Portal BMax que lê o funil **CRM BOXER SOLDAS do Pipefy** e o **ZEN**, corrige no Pipefy só o que as regras permitem e **avisa o resto por e-mail**. Para a equipe é um agente só: um relatório, uma chave de modo, uma entrada.

| Peça | O que faz | Quando roda |
|---|---|---|
| **Agente PCI** | Classifica lead novo em Lead / Em contato: PCI, revenda, representante, responsável, etiqueta | a cada 10 min (junto do despachante) |
| **Auditor** | Confere cards x ZEN, aplica as correções permitidas, monta o relatório | 06h e 13h (Brasília), **só em dia útil** |
| **Despachante** | Vigia os robôs; se a Vercel perdeu uma rodada, dispara de novo | a cada 10 min |
| Robôs de prazo / dinheiro | 12A, PCI X, blindadas, comissões, cashback, cheques | agenda própria (ficam separados de propósito) |

## 2. Onde está

- **Código:** repositório `Tekweld/boxer-portal-bmax`; publicado na Vercel (projeto `boxer-portal-bmax`, time `boxer-soldas1`); site bmax.boxersoldas.com.br. Enviar para a `main` publica sozinho.
- **Arquivos principais** (`src/services/`): `agenteUnico.service.js` (entrada e chave de modo), `auditor.service.js` (checagens, achados, e-mail), `auditorCorrecoes.service.js` (o que ele grava no Pipefy), `vendasZen.service.js` (card x nota/pedido do ZEN), `motorPciRunner.service.js` + `motorPciAgente.service.js` (Agente PCI), `despachante.service.js`, `revendaLeads.service.js` (roteamento de lead de revenda e Hub). Agenda: `vercel.json`.
- **Dados:** banco do Portal (tabelas `bmax_auditoria_achados`, `_correcoes`, `_execucoes`, `bmax_pipefy_cache_cards`, `bmax_venda_*`, `AuditLogs`), Pipefy (funil id 307242360), ZEN (guardado no banco), Hub (outro banco, tabela `hub_leads_revenda`).
- **Saídas:** e-mail **"BMAX - Relatório do agente"** (dia útil; destinatários = `EMAIL_AUDITOR` + André, Lucas Landriny, marketing) e a aba **Gestão → Auditor diário** do Portal (achados abertos/resolvidos, execuções, botão "Rodar simulação agora").

## 3. Acessos necessários

GitHub do repositório; Vercel (time `boxer-soldas1`); Supabase do Portal e do Hub; token do Pipefy; credencial do ZEN. As variáveis ficam na Vercel e não aparecem em texto: **nunca** colar chave em chat ou commit. Quem só opera o dia a dia precisa apenas do e-mail e do Portal (perfil admin) e do Pipefy.

## 4. Rotina diária (sem programar)

1. **06h30 e 13h30:** abrir o e-mail do relatório (ou a aba Auditor diário). Se não chegou em dia útil, ver "Quando algo dá errado" (seção 8).
2. Ler por tema (seção 5). Primeiro dinheiro e robôs (temas 1 a 5), depois dados que travam comissão (6, 13 a 16, 27).
3. Corrigir no Pipefy ou no ZEN. O auditor reavalia na rodada seguinte e o achado some sozinho quando a causa acaba.
4. Casos justificados: comentar no card, **"Divergência justificada: motivo e valor"** (ou "…venda complementar de R$ valor"). O auditor lê o comentário e confere se nota + complemento = card. Quem pode justificar: André, Julio, Bruno.
5. Dúvidas do auditor (tema 19): ele não adivinha. Decidir no card e deixar o campo preenchido.

## 5. Os temas do relatório (o que significa e quem age)

| Tema | Significa | Ação |
|---|---|---|
| 1 a 2 | Saldo diferente do extrato; créditos anormais em 24h | Parar e chamar quem programa antes de mexer em saldo |
| 3 a 5 | Checagem/rodada falhou; robô sem sucesso | Ver seção 8 |
| 6 | Venda sem PCI, produto, classe, revenda ou representante | Completar no card (sem PCI/classe a comissão não é creditada) |
| 7 | Mudança de PCI/produto/classe | Conferir; botões "Está certa" / "Voltar para X" |
| 8 e 9 | PCI não combina com produto; PCI12/12A com responsável que não é o André | Corrigir PCI ou responsável |
| 12 | PCI12a sem resposta da revenda | Cobrar a revenda/representante (prazo é 60 dias) |
| 13 | Venda sem nota no ZEN | Conferir se a nota existe e o CNPJ do card |
| 14 | Nenhuma nota do ZEN com o valor do card (até 1%) em ±30 dias | Valor errado no card, faturamento parcial ou outro CNPJ |
| 15 | Produto do card diferente da nota | Corrigir produto no card |
| 16 | Venda sem CNPJ válido | Colocar o CNPJ do cliente |
| 19 | Dúvida do auditor (etiqueta/responsável/representante) | Decidir e preencher |
| 22 | Representante "Outro" ou fora das opções | Ajustar no card |
| 23 | Classe do card diferente da classe da nota | Só informa; **nunca** é alterada sozinha |
| 24 | Nota de outro mês que o fechamento | Corrigir a data de fechamento se for o caso (influi na comissão) |
| 25 | CNPJ da própria empresa no lugar do cliente | Trocar pelo do cliente |
| 26 | Valor do card inclui brinde | Ajustar para o valor das notas de venda |
| 27 | Valor do card diferente do ZEN ao centavo | Ajustar Valor total para o valor do **pedido** (sem frete) |

**Valor do card = total do pedido do ZEN, sem frete.** A nota traz frete (R$ 120 a 178 por UF), o card não. Desde 18/12/2026 o agente **corrige o Valor total** quando a diferença para o ZEN é de até 1% e há uma única nota ligada (guarda o valor antigo em `bmax_auditoria_correcoes` e comenta no card; a comissão é recalculada pelo Portal). Acima de 1% ou com mais de uma nota, só avisa. Do mesmo modo, troca a Classe de preço pela da nota do ZEN (tabela Boxer) e a Máquina "Outro" pela opção do item da NF. Mês da NF diferente do fechamento continua com o time.

## 6. Regras fixas (não mudar sem decisão do André)

- **Janela:** só entra card criado desde **01/05/2026** ("Data de criação (RD)", senão data do Pipefy) ou **vendido com fechamento desde 01/09/2026**. Fora dela o card fica como está, mesmo com dado faltando. Uma trava geral no código impede qualquer gravação fora da janela.
- **Perdidos:** card em "Perdidos | Sem Perfil" não é tocado, em nenhuma data.
- **Marco de 03/12/2026:** venda fechada antes disso só gera alerta ou proposta (campo vazio pode ser preenchido).
- **Tipo de card (pela etiqueta de funil):** "Indústria" = etiqueta **RD: Indústria** (Qualificado, Meta Ads etc. são só apoio). Card só com **RD: Revenda** ou **RD: BMAX** tem outro objetivo: o agente só completa CEP (os dois campos), cidade, estado, CNPJ, interesse, etiqueta, responsável e representante; **nunca** PCI, segmento, revenda/loja, classe, valor ou ZEN. Com duas etiquetas de funil, vale Indústria e a extra é apagada.
- **Responsável de lead de revenda:** Cristina quando a cidade é "Interno - Cris"; André quando há representante (que fica no campo Representante e no Hub). Representante de RD: BMAX: o da negociação do Portal, senão o do Motor PCI; só preenche vazio.
- **Nunca faz sozinho:** alterar classe de preço preenchida, corrigir Valor total, mexer em saldo/extrato/cashback, trocar revenda/representante de venda anterior a 03/12, tocar os cards da Cristina e os leads de revenda em Negociação.
- **Dois CEPs:** "CEP" e "CEP da empresa" ficam sempre preenchidos; o preenchido copia para o vazio.
- **Limites por rodada:** 40 ações no Pipefy, 15 vendas em análise (rodízio de 6h), 60 espelhos de CEP; o Agente PCI faz no máximo 20 por ciclo e 50 por dia.

## 7. Modos, simulação e como desfazer

- **Chaves na Vercel:** `AGENTE_MODO` (opcional; quando existe manda nas duas outras), `AGENTE_PCI_MODO` e `AUDITOR_CORRECOES` (desligado / simulação / ligado). Valor inválido nunca liga nada. Trocar variável exige novo deploy.
- **Simular sem gravar:** Portal → Gestão → Auditor diário → "Rodar simulação agora". Por rota (precisa da chave do cron): `/api/cron/auditor?rodada=manha&dry=1` e `/api/cron/agente?escopo=rapido|completo|prazo&dry=1`.
- **Desfazer:** cada correção do auditor fica em `bmax_auditoria_correcoes` (campo, valor antes, depois, `desfeito_em`); cada gravação do Agente PCI fica em `AuditLogs` (`agente_pci_gravou`, com `desfazer`). Antes de reverter em massa, conferir ao vivo no Pipefy que ninguém alterou o campo depois e reler após gravar.

## 8. Quando algo dá errado

1. **Relatório não chegou (dia útil):** olhar `bmax_auditoria_execucoes` (última linha, `erro`, `email_enviado`) ou a aba Auditor diário. A Vercel às vezes perde o disparo; o despachante recupera em até ~10 min + carência. Se não recuperou, alguém com a chave do cron roda `/api/cron/auditor?rodada=manha`.
2. **Tema 3 ("checagem falhou"):** quase sempre é credencial do ZEN ou do Pipefy vencida. Não resolve achado antigo; corrigir a causa e esperar a rodada seguinte.
3. **Correção errada num card:** reverter o campo (seção 7), registrar o caso em `project_bmax_pendencias_atuais.md` e abrir a regra para ajuste.
4. **Nunca** rodar script que grava em produção sem simulação, sem conferir a janela e sem releitura do Pipefy.

## 9. Mudar uma regra ou corrigir o agente (quem programa)

1. Ler `.claude/memory/MEMORY.md`, depois `project_bmax_agente_unico_estado_2026_12_17.md` e `project_bmax_pendencias_atuais.md`.
2. Trabalhar em cópia separada, `git fetch` e juntar o que o outro colaborador (Ayrton) enviou **antes** do push; nunca forçar o envio.
3. Rodar `npx jest` (hoje 764 testes). Toda regra nova de gravação precisa de filtro de **janela**, de **Perdidos** e do **tipo de funil**.
4. Publicar só com aprovação do André; conferir na rodada seguinte e registrar no `project_bmax_pendencias_atuais.md`.
5. Documentar na mesma sessão: `DOCUMENTACAO_TECNICA.md`, este manual e a memória.
