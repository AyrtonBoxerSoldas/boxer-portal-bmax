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
- `src/data/ibge_responsaveis.json` (set/2026) só tem o Vendedor Técnico e está **desatualizado em 248 municípios** em relação à planilha de 17/11: MG 157 (Lucas Ferreira → Carlos), SP 66 (Max → Carlos), SP 10 (Max → Lucas), SP 12 (Lucas → Max), 3 outros. O JSON novo (`src/data/ibge_area_vendedores_2026-11-17.json`) já foi gerado e **ainda não está ligado ao robô do PCI12**; trocar muda quem recebe os 12B nesses municípios (decisão do André).
- A tabela `comercial_bmax_cobertura` (representante por município) tem **294 municípios sem representante que a planilha nova já tem**: PR 48 (Representacoes Patrick), GO 245 e DF 1 (Rodrigues Representacoes, que **não existe** em `comercial_representantes_bmax`). 103 municípios com DDD diferente. Diferenças em `Documentação/Planilha_Areas_Vendedores_diferencas_30-11-2026.xlsx`.

## Decisões do André em 30/11/2026 (Motor PCI)
- **Origem do lead = revenda** quando: etiqueta "RD: BMAX"; criado no Portal por revenda ou representante; ou criado pelo **ADM em nome de uma revenda**; vale também para revenda **não-BMax**. Todo o resto é Boxer.
- E-mails de aviso: `andre.coelho@boxersoldas.com.br`, `lucas.landriny@boxersoldas.com.br`, `marketing@boxersoldas.com.br`.
- O agente só atua em cards na **etapa 1 (Lead)** do CRM BOXER SOLDAS; da etapa 2 em diante nunca mexe. Em dúvida: PCI vazio, etiqueta "⚠ Incompleto" e aviso com link do card.
- Campos que o agente grava: PCI, Revenda/Loja, Representante, Segmento de produto, Estado e Cidade, etiqueta "RD: Indústria" e Responsável (regra acima). Classe de preço só sugere 6 no PCI 12.
- Criado no Pipefy em 30/11/2026 o campo **"Faixa de valor"** (id `faixa_de_valor`, formulário inicial): "Até R$ 25 mil" / "Acima de R$ 25 mil" / "Não se aplica (robô ou laser)". **Não foi marcado obrigatório no Pipefy** porque o Portal (Nova Negociação e o fluxo PCI12 que move de Lead para Negociação) e o SDR-IA criam e movem cards por API e passariam a falhar; a obrigatoriedade é cobrada pelo agente/auditor (etiqueta "⚠ Incompleto").

**Why:** o André pediu que a regra de responsável ficasse clara na memória, por tipo de usuário e funcionalidade, incluindo o André no PCI 12.
**How to apply:** ao tocar em responsável de card, ler esta nota; confirmar no código (`responsavel.service.js`, `pci12Tracking.service.js`) antes de afirmar. Não ligar o JSON novo ao robô sem aprovação.
