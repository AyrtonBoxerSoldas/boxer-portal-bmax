---
name: project-bmax-pendencias-atuais
description: Lista ÚNICA das pendências ABERTAS do Portal BMax (reorganizada em 17/12/2026): conferências próximas, decisões do André, ação do time no Pipefy, técnico e futuro. Regras e estado do agente em project_bmax_agente_unico_estado_2026_12_17.md.
metadata:
  type: project
---

# Pendências abertas do Portal BMax (reorganizada em 17/12/2026)

Só entra aqui o que AINDA NÃO foi resolvido. Ao resolver um item, apagar daqui e registrar no `Documentação/Registro_Mudancas_Portal_BMax_<data>.md` e, se mudar regra, em `project_bmax_agente_unico_estado_2026_12_17.md` e `DOCUMENTACAO_TECNICA.md`. Histórico antigo: `project_bmax_pendencias.md` (novembro). Regras do agente (janela, Perdidos, funis, valor ao centavo): ver o arquivo de estado do agente e `MANUAL_OPERACAO_AGENTE.md`.

## 1. Conferir nos próximos dias
1. **Rodadas de 16/12 (13h) e 17/12:** sem erro "fora da janela do Portal" (corrigido em eaf3038); tema 27 com Ambipar 1479801338 (card R$ 3.148,70 x pedido R$ 2.998,70), 1479806840 (1.800 x 1.680) e 1479805970 (920,60 x 800,60); representante dos cards RD: BMAX; e-mail único "BMAX - Relatório do agente" com a seção do Agente PCI.
2. **Fim de semana 19–20/12:** sem e-mail; **segunda 21/12:** relatório com a seção do Agente PCI de 18 a 20/12.
3. **Card PLANALTO (1479806336):** R$ 41.718 vendido em 14/10 com CNPJ 68.551.242/0001-07, vínculo parado em 09/12 como "sem_nota" (CNPJ antigo 20.271.402/0001-38) e sem achado aberto; descobrir por que saiu da conferência e se é falha do auditor.
4. **Conferências de 11/12 ainda sem confirmação registrada:** primeira troca real do 12A vendido (`PCI12A_TROCA_ETIQUETA=ligado` desde 10/12: "RD: BMAX" + "12A – Vendido (revenda)", número Indústria do BAV sem queda); botões "Está certa" / "Voltar para X" nos avisos de mudança; tema 22 (`rep_sem_cadastro`); classe de preço preenchida sozinha em vendas desde 01/12; TUBOARTE (1484064375); painel/extrato logado como representante e funcionário Boxer (commit cab68a2).
5. **Planilha de conferência de 14/12** (`Documentação/Conferencia_Portal_Pipefy_RD_14-12-2026.xlsx`): 13 CNPJs com cards duplicados abertos (31 cards, o time decide qual manter); 7 cards 12A abertos que o Portal marca vencido/perdido (Luitex Sumaré, Companhia Brasileira, Alcav Tech, WST x4); 5 linhas do controle de 19/11 sem card.

6. **17/12: Estado/Cidade pelo CEP também em Indústria + classe sem UF não compara (no ar).** Caso Flavio Alves (1479794315, BA): sem Estado a conta da classe assumia SP e acusava Classe 5. Agora o agente completa Estado e Cidade vazios pelo CEP/CNPJ (12 cards Indústria da janela, 10 com CEP) e o tema 23 pula card sem UF. CONFERIR: Flavio Alves com Estado Bahia (BA) e o alerta de classe sumido; os 6 alertas de classe abertos reavaliados.
7. **17/12: BBA (1479793581) e M. R. Cerri (1479800581).** BBA: o card estava em R$ 5.500; a NF 145265 (25/09, R$ 5.723) nunca foi ligada ao card (aparecia só como "pista") e o time mudou o Valor total para R$ 5.723 depois da rodada das 06h. CONFERIR na próxima rodada: a NF é ligada e, se o pedido do ZEN for R$ 5.500, o tema 27 pede para voltar a R$ 5.500. Cerri: RESOLVIDO pelo time em 17/12: o André corrigiu o fechamento para 30/04/2026 (= data da NF 124233, R$ 17.840 = pedido 30486); conferido que `avaliarVenda` dá "ok" com diferença de 0 dia. Falta só a próxima rodada reavaliar e sumir o alerta "sem nota". DECIDIDO pelo André (17/12): a regra dos 30 dias NÃO se abre; o time corrige a data no card, porque outras funções da empresa dependem do preenchimento correto.

8. **18/12: CNPJ pelos comentários (código pronto, aguardando envio) e classe de preço das vendas recentes.** Os leads com CNPJ vazio nunca liam comentários (só vendas liam): Felipe Cesario 1479773658, Jaguara 1479773653 e Caio Souza 1479773628 tinham CNPJ válido no comentário; Simone 1479773635 e Marcelo 1479773618 não têm em lugar nenhum. Agora o auditor (`auditorCorrecoes`, passo 1b) grava o único CNPJ válido das notas/comentários (dois = dúvida; Cristina e "RD: Revenda" fora de Lead/Em contato nunca) e a lista "sem CNPJ" do resumo diz se achou nos comentários. Classe de preço: o campo existe e está editável no pipe (confirmado); 603 vendas sem classe, 590 fora da janela (não tocadas). Das 13 na janela, TUBOARTE (1484064375) foi preenchido com Classe 4 (preço da nota) e, por decisão do André (18/12), os outros receberam: abaixo da Classe 1 → Classe 1 (CAT TRON 1485034700, Plural 1490210722, JJ Corp 1490221878, Reltech 1483406030, Coifas 1484063957); entre duas classes → a mais próxima (na tabela Boxer) (Viviane 1485028622 → primeiro gravei Classe 3 por engano usando a tabela de revenda e corrigi para Classe 6: o Portal BMax usa SEMPRE a tabela Boxer, nunca a de revenda; o card dela ainda tem o CNPJ errado da Tekweld e R$ 52.000 x NF R$ 55.000); acima da Classe 6 → Classe 6 (Alpha 1479772168). AINDA SEM CLASSE (o André vai ver): sem máquina da tabela J C Máquinas do Campo 1479801655, V. G. Lopes 1479803721, Fermaquinas 1479803324, Terra Viva 1479802841; sem Valor total Zatti 1479805534. Possível próximo passo: o agente aplicar sozinho essas 3 regras (abaixo da 1 / entre duas / acima da 6) nas vendas desde 01/12.

## 2. Decisões do André em aberto
- Destino dos **155 leads "RD: Revenda" em Negociação** (criados 03/2025 a 11/2026, André responsável, 143 com representante, nenhum no Hub). O agente não mexe neles. Recomendação: criar fase "Repassado ao representante" e mover; depois mandar ao Hub só os recentes em lotes. Os 5 da Cristina também ficam.
- O agente deve **corrigir sozinho Valor total e representante de vendas anteriores a 03/12**? Hoje só alerta/proposta (GALMAR, SOIMA, JJCORP têm Sem revenda/Sem representante com o Motor indicando). Valor total só com aprovação (comissão já lançada exige recálculo/estorno).
- Quando criar `AGENTE_MODO` na Vercel (começar em simulação).
- **Aviso aos representantes:** reconstruir (hoje só alerta de lead blindado pelo cron `agente-pci-resumo`; decidir o que o representante recebe: blindagem, lead novo da região, cobrança; juntar com o Hub).
- Restaurar "RD: Indústria" nos 4 cards fora da janela mexidos pelo Agente PCI (A J Móveis, BIMOVE, RONDINEI, Visari), se algum era original; apagar os comentários "🤖 Auditor: ..." deixados em cards fora da janela, se quiser.
- 5 leads sem CNPJ (Lead/Em contato, ~26 dias) nunca são classificados (o Agente PCI só trata CNPJ de 14 dígitos): tratar ou deixar.
- WST: login e cashback FICAM (ela termina seus cards); saque bloqueado e fora do Motor. Resta a "Consulta de Lead" do bmax-motor ainda tratar CNPJ no funil de revenda inativa como blindado.
- Resumo do Agente PCI também às 13h (hoje só 06h); atribuir responsável nos cards antigos da fase Lead (hoje só sugere); como responder o cliente que falava com a IA (`id_conversa`).

## 3. Ação do time no Pipefy/ZEN (o agente só aponta)
- **Classe de preço** dos 6 cards da planilha `Classe_de_preco_card_x_nota_ZEN_10-12-2026.xlsx` (Autolife, Biosafe, Jsp Glass, Flavio Alves, Paulo Zortaka, Amilton); o agente nunca altera classe preenchida.
- **Valores de card a acertar:** MACOL de maio (1479801319); Rosman (1479803474) → R$ 40.120; Truck Ceg (1479802366) R$ 18.300 x notas R$ 18.502,14; Viviane (1485028622) trocar CNPJ e explicar R$ 52.000 x pedido R$ 28.900; Jjcorp (1479801314) nota de brinde R$ 18.523,80; Agavi (1479803421) comentar "Divergência justificada: venda complementar de R$ 24.500"; os 3 do tema 27 (Ambipar, 1479806840, 1479805970) ajustar para o valor do pedido.
- Achados contínuos de todo e-mail (planilhas anexas: cards x NF e leads sem CNPJ válido).
- Os 3 robôs PCI 13 (Thibra, Novoletto, Unidral): Segmento de Máquinas para Robô; cards duplicados de verdade (TECNOSERVICE/TECNOSERVISE): juntar ou encerrar; "Faixa de valor" (faixa_de_valor) sobrando no Pipefy (só o admin do pipe apaga).
- Cards só-Revenda/BMAX da janela sem CEP/cidade/estado: o agente completa; Perdidos e fora da janela ficam como estão.

## 4. Técnico
- **Agente único:** etapa 2 (registro e e-mail únicos: `AuditLogs agente_pci_*` x correções do auditor) e etapa 3 (robôs `pci12a-prazo`, `pcix-prazo`, `blindadas-prazo`, `pci12-followup`, `status-x-etapa`, `termos-prazos` como regras do agente, um por vez; os dois últimos ainda usam `rd.leads` legado). Despachante, robôs de dinheiro e syncs ficam separados.
- **Crons da Vercel perdem disparos:** medir o que o despachante recupera; criar `CRON_TRIGGER_KEY` no GitHub e na Vercel (André; segredo não passa pelo chat) para `.github/workflows/despachante.yml`; incluir `auditor` em `ESPERADOS` (`roboMonitor.service.js`) quando as rodadas automáticas estiverem confirmadas.
- Feriado em dia de semana ainda gera relatório (não tratado).
- Forçar atualização incremental do cache do Pipefy antes de cada ciclo (ação manual pode levar até 30 min para aparecer); rotina para refazer o cache sem improviso (`feedback_bmax_cache_pipefy_preaquecer.md`).
- Login do ZEN no `.env` local devolve "auth 400": atualizar (André, sem passar senha pelo chat). Sem `CRON_SECRET`/`EMAIL_AUDITOR` locais: não dá para disparar o cron nem rodar o auditor inteiro de fora.
- Mecanismo das 48 h do PCI 12 → 12B (`PIPEFY_EMAIL_POR_DONO_RD`, 6964d61): nunca testado de ponta a ponta com card real.
- Ideia (política 8.1): conferir a observação do pedido do ZEN (Vendedor, Representante, Revenda e comissões) contra o card. Ampliar checagens uma a uma, só aviso (ids órfãos, etiqueta ausente, prazos parados, representante sem e-mail).
- Pipefy/cadastro: negociações novas da revenda (BOX>REV) vão para o pipe BMAX antigo que o Portal não lê; "Motivo de perda" do Portal x campo do Pipefy (36 opções); etapa 6 do código único (aposentar `bmax_grupos`); auditoria de PCI e classe das comissões em produção; 1 id RD sem card (`6ad0cc79b374480028df20fb`); cobertura: ~3,5 mil municípios "Interno - Cris" sem representante, DDD diferente em ~103 municípios, 29 cidades de fronteira do DDD 35 (`Documentação/MG_cidades_de_fronteira_DDD35_30-11-2026.xlsx`).
- Telas nunca testadas logado: PCI 12A como admin/representante/revenda; saque em nome da revenda (exige 2 admins ativos). O André loga no navegador do app; decidir se o representante pode marcar Vendido/Perdido no 12A.
- Módulo PCI X pronto e DESLIGADO (`PCIX_ATIVO`): falta regra de origem do lead (Boxer x revenda) e etiqueta "Produto Não Bmax".
- Gap: formulário do site de revenda/representante ainda cria negociação só no RD (fora da lista por decisão do André, 14/12).

## 5. Negócio e futuro
- PCI 12 só para revenda cujo grupo comprou o modelo (meta ~mar/2027): `project_bmax_pci12_historico_compra_2027.md`.
- Ler a "Política Comercial de Revendas" (V2, 29/07/2026) e o "Boxer HUB - Guia rápido" (V1, 10/12/2026) se forem úteis ao agente (Industrial BMax V9 já em `reference_bmax_politica_comercial.md`).
- Fora daqui por decisão do André: margem de contribuição; Stegia gravando "Responsável" vazio (ele resolve por fora; o agente repõe).

**Why:** o André quer uma lista única e enxuta, sempre atualizada no repositório e na memória, para retomar o trabalho sem reconstruir o contexto.
**How to apply:** ao concluir um item, APAGAR daqui e registrar no Registro do dia; ao descobrir um novo, incluir na seção certa com a data. Não duplicar a lista em outros arquivos: apontar para este.
