---
name: project-bmax-regra-responsavel-do-card
description: Como definir o RESPONSÁVEL de um card do Pipefy no BMax (30/11/2026): planilha de áreas por município (Vendedor Técnico), André no PCI 12/12A, representante pela cobertura, tipos de usuário do Portal e o que o robô já faz.
metadata:
  type: project
---

# Quem é o responsável de um card (regra do projeto, confirmada em 30/11/2026)

## Fonte única: a planilha de áreas por MUNICÍPIO (não por DDD)
- Arquivo do André: `Documentação/Base IBGE_Area Vendedores Boxer.xlsx` (versão de **17/11/2026**), aba "Base IBGE", **5.571 municípios** (chave: código IBGE de 7 dígitos). Três colunas de responsabilidade por município:
  - **Vendedor Técnico** (Carlos 5.028 · Lucas Ferreira 299 · Max 244) = **o responsável do card** (VI/VT, quem conduz a venda e recebe a comissão de vendedor).
  - **Técnico de Aplicação** (Ramon 5.225 · Marcos 244 · Daniel 102) = apoio técnico/demonstração; **não** é responsável de card.
  - **Novo Responsável Comercial** = o **representante** da região (Victor Representante = Victor VLM; Chico = Francisco Campopiano; Hugo Lestenski Carpanese = Hugo Carpanese; Fernando Marques Representante; Fernando Augusto; P Mancini = Caio P Mancini; Representacoes Patrick; Rodrigues Representacoes) ou **"Interno - Cris"** quando NÃO há representante (3.512 municípios). "Interno - Cris" = campo REPRESENTANTE "Sem representante".
- Em SP capital há ainda a coluna "Areas de SP" (ex.: Zona Leste).
- O **Motor** (navegador) usa a tabela de DDD (`comercial_bmax_vendedores`); isso é **legado**. Vale a planilha por município. O prompt-base do agente (§8.5) ainda diz "tabela DDD" e deve ser lido assim: planilha por município.

## Regra por situação
| Situação do card | Responsável |
|---|---|
| PCI 1 a 11 (Boxer conduz) | **Vendedor Técnico do município** |
| **PCI 12** (revenda ainda vai decidir) e **12A** (revenda assumiu) | **André Coelho** |
| **12B** (por escolha da revenda ou sem resposta em 48 h úteis) | volta ao **Vendedor Técnico do município** (o robô usa a planilha) |
| Lead de origem revenda (PCI 13 a 16) | o Portal define; o agente do Motor PCI não mexe |
| Exceção do representante (representante preenchido e responsável = André Coelho) | representante conduz; comissão majorada e sem vendedor interno |
| Venda sem PCI | sem responsável automático (dúvida: o agente deixa vazio e avisa) |

## O que o Portal já faz (não duplicar)
- `sync-revenda-rep-rd` detecta PCI12 novo, **troca o responsável para André**, guarda o dono original (`bmax_pci12_tracking`) e inicia o prazo de 48 h úteis; `pci12-followup` aplica 12B e devolve o card ao responsável pela planilha (`lerPlanilhaResponsavel` em `responsavel.service.js`).
- Tipos de login do Portal: **adm**, **representante**, **revenda**, **funcionario** (funcionário Boxer com o módulo do representante). Quem cria o card pelo Portal: revenda, representante ou adm; o responsável gravado vem de `RD_OWNERS` (constants) e da planilha.

## ATENÇÃO: o Portal ainda usa a planilha ANTIGA
- `src/data/ibge_responsaveis.json` (set/2026) só tem o Vendedor Técnico e está **desatualizado em 248 municípios** em relação à planilha de 17/11: MG 157 (Lucas Ferreira → Carlos), SP 66 (Max → Carlos), SP 10 (Max → Lucas), SP 12 (Lucas → Max), 3 outros. O JSON novo (`src/data/ibge_area_vendedores_2026-11-30.json`) já foi gerado e **ainda não está ligado ao robô do PCI12**; trocar muda quem recebe os 12B nesses municípios (decisão do André).
- A tabela `comercial_bmax_cobertura` (representante por município) tem **294 municípios sem representante que a planilha nova já tem**: PR 48 (Representacoes Patrick), GO 245 e DF 1 (Rodrigues Representacoes, que **não existe** em `comercial_representantes_bmax`). 103 municípios com DDD diferente. Diferenças em `Documentação/Planilha_Areas_Vendedores_diferencas_30-11-2026.xlsx`.

## Decisões do André em 30/11/2026 (Motor PCI)
- **Origem do lead = revenda** quando: etiqueta "RD: BMAX"; criado no Portal por revenda ou representante; ou criado pelo **ADM em nome de uma revenda**; vale também para revenda **não-BMax**. Todo o resto é Boxer.
- E-mails de aviso: `andre.coelho@boxersoldas.com.br`, `lucas.landriny@boxersoldas.com.br`, `marketing@boxersoldas.com.br`.
- O agente só atua em cards na **etapa 1 (Lead)** do CRM BOXER SOLDAS; da etapa 2 em diante nunca mexe. Em dúvida: PCI vazio, etiqueta "⚠ Incompleto" e aviso com link do card.
- Campos que o agente grava: PCI, Revenda/Loja, Representante, Segmento de produto, Estado e Cidade, etiqueta "RD: Indústria" e Responsável (regra acima). Classe de preço só sugere 6 no PCI 12.
- Criado no Pipefy em 30/11/2026 o campo **"Faixa de valor"** (id `faixa_de_valor`, formulário inicial): "Até R$ 25 mil" / "Acima de R$ 25 mil" / "Não se aplica (robô ou laser)". **Não foi marcado obrigatório no Pipefy** porque o Portal (Nova Negociação e o fluxo PCI12 que move de Lead para Negociação) e o SDR-IA criam e movem cards por API e passariam a falhar; a obrigatoriedade é cobrada pelo agente/auditor (etiqueta "⚠ Incompleto").

**Why:** o André pediu que a regra de responsável ficasse clara na memória, por tipo de usuário e funcionalidade, incluindo o André no PCI 12.
**How to apply:** ao tocar em responsável de card, ler esta nota; confirmar no código (`responsavel.service.js`, `pci12Tracking.service.js`) antes de afirmar. Não ligar o JSON novo ao robô sem aprovação.

## Motor PCI no servidor: resultados do teste em modo sombra (30/11/2026) e política de confiança
- Amostra fixa de 120 cards reais (45 já trabalhados, 30 em Lead com PCI, 45 em Lead sem PCI), só com revendas que já existiam na data do card. **Confiança alta/média: 51 iguais de 57 (89%)**. Os 6 diferentes são plausíveis (revenda ou representante cadastrado diferente, CNPJ, campanha x segmento).
- **Confiança baixa (produto deduzido só do texto livre da aplicação/conversa): onde já havia PCI humano, o motor bateu em 6 de 11 (55%)**: lasers viraram "máquina". Política recomendada: confiança baixa NÃO grava; deixa PCI vazio, põe a etiqueta "⚠ Incompleto" e manda a sugestão por e-mail com link do card.
- Produto é deduzido nesta ordem: modelo citado, campanha/fonte/origem do lead, segmento do card, texto livre, título. Valor: valor/faixa do card, depois modelo x quantidade pela Tabela de Preços (pv_sp, tabela 2), depois "2 máquinas ou mais = acima de R$ 25 mil; 1 = até".
- Lead de origem revenda (RD: BMAX, criado por revenda/representante ou pelo ADM em nome de revenda) e lead com interesse "revenda": o agente NÃO altera nada (PCI, revenda, representante, responsável).
- Responsável: só para cards que chegarem DEPOIS de o agente entrar no ar; os existentes mantêm o responsável atual (decisão do André).
- Município sem representante na cobertura: usar o representante da revenda escolhida.

## Atualização 30/11/2026 (André)
- **"Interno - Cris" na planilha = SEM representante.**
- **Preço para estimar valor**: tabela BMax (`?t=2`), coluna "c/ desconto", SEMPRE classe 6 e origem **Revenda** (mesmo lead que chegou pela Boxer). UF do card (SP se não houver).
- **Segmento sugerido** pelo produto (anúncio de laser → Laser).
- **Vendedor técnico**: fonte única `src/data/ibge_area_vendedores_2026-11-30.json` (usada pelo robô PCI12B do Portal, `responsavel.service.js`, e pelo agente PCI). Base = planilha 17/11 + `Divisao_Cidades_DDD14_19_Marketing` (30/11: DDD 14/19 por cidade Lucas/Max; DDD 35 Sul de MG = Max; Carlão = Carlos). Planilha atualizada em `Documentação/Base IBGE_Area Vendedores Boxer_30-11-2026.xlsx`.
- **Cobertura (boxer-sistemas)**: 294 municípios sem rep receberam Patrick (48, PR) e Weberson (246, GO/DF; "Rodrigues Representações" = Weberson). Backup: `Documentação/Backups_Banco/comercial_bmax_cobertura_ANTES_30-11-2026.json`. Pendente: Santa Isabel/GO (cobertura Caio P Mancini x planilha Weberson); tabela `comercial_bmax_vendedores` (DDD→Lucas/Max do Motor) ainda com a regra antiga (35→Lucas; 14/19→Max).
- **Decisão 30/11 (André): Sul de MG definido pelo DDD 35 (159 municípios = Max)**, por enquanto. 29 cidades de fronteira (21 com DDD 35 fora da mesorregião Sul/Sudoeste, ex. Lavras; 8 do Sul com outro DDD) listadas em `Documentação/MG_cidades_de_fronteira_DDD35_30-11-2026.xlsx` para revisão futura. **GO inteiro (246) = Weberson** na cobertura (Santa Isabel corrigida).
