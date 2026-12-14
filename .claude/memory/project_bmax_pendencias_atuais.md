---
name: project-bmax-pendencias-atuais
description: Lista ÚNICA das pendências ABERTAS do Portal BMax (limpa em 10/12/2026, noite): só o que ainda não foi resolvido. O histórico do que foi feito está nos Registros de mudança e no DOCUMENTACAO_TECNICA.md.
metadata:
  type: project
---

# Pendências abertas do Portal BMax (limpa em 10/12/2026, noite; atualizada às 23h)

Só entra aqui o que AINDA NÃO foi resolvido. O que já foi feito está em `Documentação/Registro_Mudancas_Portal_BMax_<data>.md` (o mais recente: `..._10-12-2026.md`) e no `DOCUMENTACAO_TECNICA.md`. Ao resolver um item, apagar daqui e registrar no Registro do dia. `project_bmax_pendencias.md` é só histórico de novembro.

## 1. Conferir em 11/12/2026 (e-mail do Auditor das 06h) — começar por aqui

1. **Primeira troca real do 12A vendido** (`PCI12A_TROCA_ETIQUETA=ligado` desde 10/12 à noite): log "Rastreio 12a" sem "SIMULAÇÃO", card com "RD: BMAX" + "12A – Vendido (revenda)" e o número Indústria do BAV sem queda.
2. **Botões "Está certa" / "Voltar para X"** nos avisos de mudança: aparecem e funcionam no primeiro uso real.
3. **Tema 22** (`rep_sem_cadastro`): só "Outro" e nome fora das opções do Pipefy; nenhum representante/funcionário Boxer de fora do BMax.
4. **Classe de preço preenchida sozinha** (vendas desde 01/12/2026): conferir os primeiros comentários do auditor (origem "nota do ZEN" ou "Valor total do card").
5. **TUBOARTE (1484064375):** CEP 63475000, "Sem revenda", "Sem representante", Máquina "Hardcut 82".
6. **Regras novas do vínculo card x nota (no ar 10/12 noite):** MACOL de maio (1479801319) passa a ser o avisado (card R$ 9.775,36 x nota 125801 R$ 7.879,28) e o de junho some; Rosman (1479803474) no tema 26 (brinde no card, valor certo R$ 40.120); Viviane (1485028622) no tema 25 (CNPJ da Tekweld); Jjcorp (1479801314) deixa de casar com a nota de brinde; 2 vínculos desfeitos por data (1479793581 e 1479800581, nota a mais de 30 dias do fechamento); ~8 casos no tema 24 (nota de outro mês); fila "N vendas com pendência" e CEP em lote de 25.

7a. **Painel e extrato (no ar 10/12 noite, cab68a2):** conferir logado como representante (card de comissão e contagem de PCI mudam com a revenda escolhida; "Todas" = saldo total do extrato), como funcionário Boxer (card com o saldo das revendas, igual ao admin, sem abrir extrato) e o Extrato de Comissões do admin listando as 39 revendas cadastradas (Ultra Maquinas com R$ 0).

## 1b. Revenda inadimplente (WST, 10/12/2026) — decidir e construir

7b. **Revenda inadimplente (WST)** (Política BMax cap. 4). FEITO e no ar em 10/12 noite: as 3 lojas da WST estão inativas; Desativar tira do Motor (conferido pelo André no Motor com o CEP 09930-270: WST não aparece; ficam Aldesoldas, Metatrônica, Ultra SP 0002/0006, AlugaASoldas), bloqueia saque (saldo R$ 7.995,75 congelado, 9fd2e31), pergunta loja/grupo (8d66563) e a blindagem por CNPJ do Agente PCI/auditor ignora revenda inativa (f896cb4). **Ainda aberto, decisão do André:** (a) login da revenda inativa; (b) cashback de vendas dela que fecharem (reter?); (c) cards abertos com ela (PCI 12/12A) — trocar revenda no Pipefy; (d) "Consulta de Lead" da tela do Motor (bmax-motor) ainda considera CNPJ no funil de revenda inativa como blindado.

## 1c. Conferência Portal x Pipefy x RD (14/12/2026)

7c. **Planilha com links:** Documentação/Conferencia_Portal_Pipefy_RD_14-12-2026.xlsx (duplicados, 12A, RD dezembro).
7d. **13 CNPJs com cards duplicados abertos no Pipefy** (31 cards): o time decide qual manter/arquivar; Companhia Brasileira de Cartucho está com Aldesoldas (12A) e Metatrônica (R$ 55 mil).
7e. **7 cards 12A abertos no Pipefy que o Portal marca vencido/perdido** (Luitex Sumaré, Companhia Brasileira, Alcav Tech, WST x4): decidir se o Pipefy ou o controle de prazo está certo e alinhar. 5 linhas do controle de 19/11 sem card no Pipefy.
7f000000000000. **15/12: RELATORIO UNICO DO AGENTE (commit local, aguardando deploy; sem chave: substitui os e-mails antigos).** Um e-mail da equipe: "BMAX - Relatorio do agente" (manha: correcoes + secao Agente PCI + casos; tarde: so se houver novo/correcao). Destinatarios em um lugar so (agenteUnico.destinatarios = EMAIL_AUDITOR + Andre, Lucas, marketing). Removidos: resumo diario separado do Agente PCI, aviso por rodada (codigo morto), planilha separada de leads sem CNPJ, chave AGENTE_EMAIL_UNICO. Continuam por serem outro assunto: avisos aos representantes (cron agente-pci-resumo), e-mails das robos de prazo para revendas, alertas dos robos. Registro (escrita) segue separado de proposito. Robos de prazo catalogados no agente (/api/cron/agente?escopo=prazo&regra=NOME&dry=1); logica nao movida (mover um por vez; status-x-etapa e pci12-followup usam rd.leads legado). CONFERIR apos o deploy, no dia seguinte: 1 e-mail so da manha (assunto Relatorio do agente) com a secao Agente PCI; ninguem recebe o resumo antigo; representantes continuam avisados; marketing e Lucas recebem o relatorio.
7f00000000000. **15/12 (fim do dia): ESTADO NO AR (ultimo commit 52bfa1e, deploy Ready).** No ar hoje: (a) valor do card x ZEN sem frete e ao centavo (alerta venda_valor_exato, tema 27; 23 de 106 vendas com diferenca); (b) auditor com 2 CEPs, representante pela cobertura, Sem PCI pelo segmento e Segmento de produto em venda; (c) agente unico etapa 1 (agenteUnico.service.js, chave AGENTE_MODO opcional; sem ela valem AGENTE_PCI_MODO e AUDITOR_CORRECOES, ambas ja existem na Vercel do boxer-portal-bmax). CONFERIR em 15/12 apos o auditor das 06h: e-mail normal com tema 27; Automatsmart (1479802276) e Nespr (1479806836) ligados a nota; Alphabras (1486070320) com Representante e CEP da empresa; 3 leads do formulario no Hub com nome, telefone e data; 9 leads Lead/Em contato reclassificados. PROXIMOS PASSOS DO AGENTE UNICO: etapa 2 (registro e e-mail unicos: AuditLogs agente_pci_* x correcoes do auditor; resumo do Agente PCI entra no e-mail do auditor) e etapa 3 (robos pci12a-prazo, pcix-prazo, blindadas-prazo, pci12-followup, status-x-etapa, termos-prazos como regras do agente, um por vez). Ficam separados: despachante (vigia), robos de dinheiro (comissoes, cashback, cheques) e syncs RD. DECISOES EM ABERTO: destino dos 155 leads de revenda em Negociacao; se o auditor deve corrigir sozinho o Valor total e o representante de vendas anteriores a 03/12 (hoje so alerta/proposta); quando criar AGENTE_MODO na Vercel.
7f0000000000. **15/12: AGENTE UNICO, etapa 1 (commit local, aguardando deploy).** agenteUnico.service.js: ponto de entrada e chave unica AGENTE_MODO (desligado|simulacao|gravar) para o Agente PCI e o auditor, sem reescrever regra; sem a chave, tudo segue como antes. Para usar: criar AGENTE_MODO na Vercel (comecar em simulacao). Proximas etapas: (2) registro e e-mail unicos; (3) robos de prazo (pci12a, pcix, blindadas, pci12-followup, status-x-etapa, termos) como regras do agente. Despachante, robos de dinheiro e syncs RD ficam separados.
7f000000000. **14/12 noite: valor do card = valor do ZEN AO CENTAVO (commit local, aguardando deploy).** Novo alerta venda_valor_exato (tema 27): toda venda ligada com valor do card diferente do pedido/nota vira cobranca de ajuste (23 de 106 hoje). Sem correcao automatica do valor (comissao); decidir depois se o auditor corrige sozinho em vendas desde 03/12. Faturamento parcial (1479803421) e nota fora da janela (1479800581, caso antigo) ficam como estao.
7f00000000. **14/12 noite: valor do card x ZEN agora SEM FRETE (commit local, aguardando deploy).** O auditor acusava "pedido/NF nao encontrado" ou valor divergente porque comparava o card com o total da NF (que inclui frete de R$ 120 a 178). Agora tambem casa com o total do pedido (valor sem frete). Conferir apos o deploy: cards Automatsmart (1479802276) e Nespr (1479806836) devem sair de valor_diverge para ok na proxima rodada do auditor. Restam 11 vinculos em divergencia/sem nota por motivo real (valor diferente, nota fora da janela de 30 dias ou sem nota guardada): 1479803421, 1485028622, 1479803474, 1479802366, 1479793581 (valor_diverge) e 1479800707, 1479806336, 1479800581, 1479802129, 1479802291, 1479800712 (sem_nota).
7f0000000. **14/12 noite (no ar: 0524384; local: segmento nas vendas):** auditor passa a preencher Segmento de produto VAZIO em venda pela máquina de interesse (caso CAT TRON/Coamassa, card 1485034700). Classe de preço desse card NÃO é determinável: nota ZEN com 2 un. a R$ 6.000 = 23% abaixo do preço da Classe 1 (desconto especial) e venda de 30/11 (antes do corte de 01/12); decisão humana: Classe 1 ou Sem Classe. **André (14/12): NÃO alterar vendas anteriores a 03/12 direto no Pipefy por enquanto (só proposta); preencher campo VAZIO segue valendo.**
7f000000. **14/12 noite: auditor com 2 CEPs, representante pela cobertura e Sem PCI pelo segmento (commit local, aguardando deploy).** Conferir após o deploy: Alphabras/Terraplenagem (1486070320) deve ganhar Representante e CEP da empresa; cards com um só dos dois CEPs devem ser completados (~1.000 em abertos/vendidos, 60 por rodada). VITRAL (1479805404) foi corrigido à mão: Lucas do Vale -> Victor VLM. DECISÃO PENDENTE: aplicar a correção de representante também em vendas anteriores a 03/12 (hoje só proposta; GALMAR, SOIMA e JJCORP têm Sem revenda/Sem representante com o Motor indicando revenda e representante).
7f000000. **RESOLVIDO (André, 14/12 noite): (a) os 12 CNPJs duplicados restantes já foram resolvidos à mão por ele; (b) login e cashback da WST FICAM DISPONÍVEIS (ela termina seus cards); só saque bloqueado e fora do Motor/novos leads.** Ignorar esses dois itens nas decisões pendentes acima; resta apenas o destino dos 155 leads de revenda em Negociação.
7f00000. **ESTADO 14/12 À NOITE (tudo no ar, último commit 7d92cae): conferir em 15/12** (1) auditor das ~06h: os 3 leads do formulário (cards 1491168214, 1491168231, 1491168252) devem ganhar responsável e linha no Hub com contato_nome/telefone/em; os 9 cards RD: Revenda em Lead/Em contato (fora Cristina) devem ganhar Interesse=Revenda e roteamento; e-mail do auditor com alerta cnpj_duplicado; (2) robô pci12a-prazo 11:00 UTC: resposta com cardsAbertosFechados vazio (os 6 já foram fechados à mão). **DECISÕES DO ANDRÉ PENDENTES:** login e cashback de vendas dos cards abertos da WST (hoje seguem; WST termina seus cards); destino dos 155 leads de revenda em Negociação; qual card manter nos 12 CNPJs duplicados restantes (7 revenda + 5 Indústria/BMAX). **FORA DA LISTA (André, 14/12):** formulário do site só no RD; RD x Pipefy (212 sem id_no_rd, 107 sem card).
7f0000. **14/12 (feito, falta deploy do código do Hub): Hub com contato.** revendaLeads.upsertLead passa a gravar contato_nome, contato_telefone e contato_em (data de criação no RD, ou criação do card); as 6 linhas existentes já foram preenchidas a partir do Pipefy. **12A coerente:** tela 19 = controle 19 = Pipefy 19 (18 PCI 12A + Ipanema, cujo PCI foi corrigido de PCI 12 para PCI 12A); 5 linhas órfãs do controle eram testes ("TESTE CLAUDE", 18/11) e foram encerradas. **Formulário do site e RD x Pipefy: fora da lista (André, 14/12).** **WST:** 3 cadastros inativos, saque bloqueado, blindagem ok; login e crédito de cashback de vendas dos cards que ela já tem seguem (WST termina seus cards).
7f000. **DEFINIR DEPOIS (André, 14/12): destino dos 155 leads "RD: Revenda" em Negociação** (etapa "Representantes" do RD, criados 03/2025 a 11/2026, todos com o André como responsável, 143 com o campo Representante preenchido, nenhum no Hub). Ninguém os acompanha hoje; o auditor NÃO mexe neles. Opções: (1) deixar; (2) criar fase de repasse no Pipefy ("Repassado ao representante") e mover os 155; (3) mandar ao Hub só os recentes, em lotes. Recomendação: 2, depois 3 para os recentes. Os 5 da Cristina também ficam intocados.
7f00. **14/12 (no ar): cards 12A vencidos/perdidos abertos no Pipefy passam a ser fechados pelo robô pci12a-prazo (6 cards: Companhia, Alcav e 4 da WST); blindagem enxerga 12A aberto; auditor alerta CNPJ duplicado e preenche Interesse nos leads de revenda em Lead/Em contato (não toca a Cristina nem os 155 em Negociação). Conferir 15/12: resposta do cron pci12a-prazo (cardsAbertosFechados) e e-mail do auditor.
7f0. **15/12: conferir os 3 leads de revenda criados no Pipefy em 14/12** (cards 1491168214 Tcp Credi/Tupaciguara-MG, 1491168231 Manfe/Curitiba-PR, 1491168252 Zanin/São Sebastião do Paraíso-MG, etiqueta RD: Revenda, vindos do formulário do RD): o auditor da manhã deve definir responsável e gravar em hub_leads_revenda para Chico, Representações Patrick e Victor.
7f. **Formulário do site de revenda/representante (FORM REVENDA/REPRESENTANTES)** ainda cria negociação só no RD (funil REVENDA - INTERNO). Migrar para o Pipefy. 107 negociações do RD sem card no Pipefy, a maioria teste/histórico; 16 de dezembro (13 teste movidas para Perdidos | Sem Perfil, 3 do formulário).
7g. **WST:** cards abertos terminam com ela (decisão 14/12). Blindagem só ignora o rabo de 60 dias de card encerrado.

## 2. Ação do time no Pipefy (o auditor só aponta)

7. **Classe de preço:** André decide a classe certa dos 6 cards da planilha `Projeto BMax/Classe_de_preco_card_x_nota_ZEN_10-12-2026.xlsx` (Autolife, Biosafe, Jsp Glass, Flavio Alves, Paulo Zortaka, Amilton). O auditor nunca altera classe preenchida.
8. **Valores de card a acertar (casos de 10/12):** MACOL de maio (valor do card); Rosman → R$ 40.120; Truck Ceg (1479802366): card R$ 18.300 x notas 132.980 + 133.371 = R$ 18.502,14 (1,1%, fora da margem); Viviane: trocar o CNPJ pelo da cliente e explicar R$ 52.000 x pedido 60059 de R$ 28.900; Jjcorp: a "venda" casava com uma nota de brinde de R$ 18.523,80 (entender com o financeiro); Agavi (1479803421): comentar "Divergência justificada: venda complementar de R$ 24.500".
9. **Achados contínuos do auditor** (planilhas anexas de todo e-mail: cards x NF do ZEN e leads sem CNPJ válido): o time corrige no Pipefy.
10. **Casos citados em 09/12** (conferir se ainda aparecem): RELTECH 1483406030 (sem classe), CAT TRON 1485034700, João Evangelista (responsável), NEXT 1479805961 e BR INDUSTRIA 1479805970 (máquina "Outro"), ALBERFLEX 1479806840 (Sem PCI com revenda/rep), Laércio Alves 1479806881 (sem CNPJ/rep), KURA 1479804297 (Sem revenda, mas Ultra Máquinas SP a 0 km).
11. **Os 3 robôs PCI 13** (Thibra, Novoletto, Unidral): trocar o Segmento de Máquinas para Robô.
12. **Cards duplicados de verdade** (TECNOSERVICE/TECNOSERVISE etc.): juntar ou encerrar.

## 3. Auditor e robôs

13. **Crons da Vercel perdem disparos:** medir quantos o despachante recupera; criar o segredo `CRON_TRIGGER_KEY` no GitHub e a mesma variável na Vercel (André; segredo não passa pelo chat) para a 2ª linha `.github/workflows/despachante.yml`; incluir `auditor` em `ESPERADOS` (`roboMonitor.service.js`) quando as rodadas automáticas estiverem confirmadas.
14. **Ideia (política 8.1):** conferir a observação do pedido no ZEN (nomes e comissões de Vendedor, Representante e Revenda, obrigatória pela Política BMax) contra o card (PCI, revenda, representante).
15. **Ampliar checagens** (uma a uma, só aviso): cards duplicados, ids órfãos, status x etapa, etiqueta ausente, prazos parados, revenda sem login, representante sem e-mail.
16. **Fase B (corrigir o valor do card sozinho):** não construída; só com aprovação do André (crédito já lançado exige recálculo/estorno).
17. **Mecanismo das 48 h do PCI 12 → 12B** (`PIPEFY_EMAIL_POR_DONO_RD`, commit 6964d61): nunca testado de ponta a ponta com card real (ex.: Arcode).
18. **Login do ZEN no `.env` local** devolve "auth 400" (credencial antiga): atualizar para conseguir conferir notas localmente (o André, sem passar senha pelo chat).

## 4. Agente PCI e blindagem

19. Decidir se o resumo do Agente PCI também sai às 13h (hoje só 06h).
20. Decidir se o agente atribui responsável também nos cards antigos da fase Lead (hoje só sugere).
21. Blindagem: como responder o cliente que falava com a IA (`id_conversa`) — hoje só a mensagem pronta no comentário; etiqueta de blindado opcional (`AGENTE_PCI_ETIQUETA_BLINDADO_ID`).
22. Melhoria: o agente forçar a atualização incremental do cache do Pipefy antes de cada ciclo (ação manual pode demorar até 30 min para ser vista).
23. **Módulo PCI X:** pronto e DESLIGADO (`PCIX_ATIVO`); ligar só quando o preenchimento dos cards for confiável; falta definir a regra de origem do lead (Boxer x revenda) e a etiqueta "Produto Não Bmax".

## 5. Pipefy, cadastro e infraestrutura

24. Rotina para refazer o cache do Pipefy no banco sem improviso (script exige `PIPEFY_TOKEN` + mapa, que só existem na Vercel; ver `feedback_bmax_cache_pipefy_preaquecer.md`).
25. Gap: negociações novas da revenda (BOX>REV) vão para o pipe BMAX antigo do Pipefy, que o Portal não lê.
26. Conectar o "Motivo de perda" do Portal ao campo do Pipefy (36 opções).
27. Campo "Faixa de valor" (faixa_de_valor) sobrando no Pipefy: só o admin do pipe apaga.
28. Etapa 6 do código único (aposentar `bmax_grupos` e o casamento por nome).
29. Auditoria de PCI e classe das comissões em produção (valor de cada comissão x política).
30. Mapa RD x Pipefy: 1 id sem card (`6ad0cc79b374480028df20fb`, representante, PCI 15, R$ 2.100).
31. Cobertura: ~3,5 mil municípios "Interno - Cris" sem representante; DDD diferente em ~103 municípios entre cobertura e planilha; 29 cidades de fronteira do DDD 35 (`Documentação/MG_cidades_de_fronteira_DDD35_30-11-2026.xlsx`) para revisão.
32. Telas nunca testadas logado: PCI 12A como admin/representante/revenda; saque em nome da revenda (exige 2 admins ativos). O Claude não entra com senha: o André loga no navegador do app. Decidir se o representante pode marcar Vendido/Perdido no 12A.

## 6. Negócio e futuro

33. **PCI 12 só para revenda cujo grupo comprou o modelo** (meta ~mar/2027): regras fechadas em 07/12/2026; ver `project_bmax_pci12_historico_compra_2027.md`.
34. Ler a "Política Comercial de Revendas" (V2, 29/07/2026) e o "Boxer HUB - Guia rápido" (V1, 10/12/2026) no site da política, se forem úteis ao auditor (a Industrial BMax V9 já está em `reference_bmax_politica_comercial.md`).
35. Ideias para reavaliar: agente único (auditor + Agente PCI + roteamento + ZEN); tag `bmax` + Observações no ZEN; data do PCI X; tabela própria de log do agente (DDL só com autorização).

Fora daqui por decisão do André: margem de contribuição (10/12: não vamos trabalhar agora); Stegia gravando "Responsável" vazio (ele resolve por fora; o auditor repõe).

**Why:** o André quer uma lista única e enxuta, sempre atualizada no repositório e na memória, para retomar o trabalho sem reconstruir o contexto.
**How to apply:** ao concluir um item, APAGAR daqui e registrar no Registro do dia; ao descobrir um novo, incluir na seção certa com a data. Não duplicar a lista em outros arquivos: apontar para este.


