---
name: project-bmax-agente-pci-2026-11-30
description: Agente PCI (30/11/2026) - classifica sozinho os leads da fase Lead do Pipefy (PCI, revenda, representante, segmento, CEP, cidade, classe, responsavel). LIGADO em modo gravar desde 30/11. Regras, limites, e-mails, desfazer e o que NAO faz.
metadata:
  type: project
---

# Agente PCI (etapa 2 do motor) — no ar em 30/11/2026

**O que é:** robô do Portal que olha os cards da fase **Lead** do pipe CRM BOXER SOLDAS (cache `bmax_pipefy_cache_cards`), aplica o motor de PCI (mesma regra do `bmax-motor`: raio 50 km, corte R$ 25.000, Diamante>Ouro>Prata) e grava o resultado no card. Roda a cada 10 min dentro do despachante (`/api/cron/despachante`, depois do `despachar()`).

**Código:** `src/services/motorPci.service.js` (regra pura, `normalizarCep`, `precoFinalClasse6`), `motorPciDados.service.js` (dados externos, `analisarCard`, `resolverCep`), `motorPciAgente.service.js` (plano de gravação e e-mails, puro), `motorPciRunner.service.js` (executor, chave, limite, desfazer), `agentePciResumo.service.js` (resumo diário). Testes ao lado de cada arquivo.

## Chave e limites
- **`AGENTE_PCI_MODO`** (Vercel, Production): `desligado` (padrão) | `simulacao` | `gravar`. **Em 30/11/2026 (tarde) foi virada para `gravar`.** Para desligar: trocar para `desligado` e redeploy (a variável só vale no deploy seguinte).
- **Limite diário: 50 cards** alterados por dia (dia de Brasília; `AGENTE_PCI_LIMITE_DIA`), 20 por ciclo. Começa pelos cards mais novos. Ignorados e renovação silenciosa de aviso não contam.
- `AGENTE_PCI_GO_LIVE` (padrão 2026-11-30): o **Responsável** só é gravado em card criado a partir dessa data; nos antigos o agente só sugere.

## O que ele mexe (e SÓ isso — trava de escopo no código)
PCI, Revenda/Loja, Representante, Segmento de produto, CEP (`cep`, campo numérico criado em 30/11), Estado, Cidade, Classe de preço (PCI 12 = Classe 6), **Responsável** (assignee, via `updateCard assignee_ids`, mesmo caminho do robô PCI 12), etiqueta **⚠ Incompleto** (id 318218387; só ela, preservando as outras) e comentário (começa com 🤖). Nunca muda de fase, valor, contato, nome, anexos.

## Regras
- Só fase **Lead**; relê o card ao vivo antes de gravar (se saiu do Lead, não mexe).
- **Lead de revenda não é tocado** (etiqueta RD: BMAX; criado no Portal por revenda/representante; ou pelo ADM em nome de revenda). Interesse "revenda" também fica de fora.
- **Nunca grava 12A/12B** (só PCI 12 puro; 12A/12B é do fluxo da revenda). Card já em 12A/12B é ignorado. PCI 12 -> responsável André, classe 6; o robô de 48 h úteis segue normal.
- **Dúvida/confiança baixa:** não grava o PCI (limpa se havia; guarda o antigo), põe ⚠ Incompleto, comenta o motivo e avisa por e-mail (andre.coelho@, lucas.landriny@, marketing@boxersoldas.com.br). Testado ao vivo em 30/11 que o Pipefy aceita limpar o PCI com valor vazio e adicionar/remover etiqueta.
- **Reanálise:** card em dúvida volta à fila quando alguém o altera depois do aviso (updated_at > último aviso). Se agora classifica: grava, comenta e tira ⚠ Incompleto. Se uma pessoa já preencheu o PCI: não sobrescreve, só tira a etiqueta. Mesmo motivo de dúvida: não repete comentário/e-mail. Card gravado/ignorado nunca volta.
- **CEP** (campo numérico, qualquer formato): aceita só dígitos, espaços ao redor, `01310-100`, `1310100` (zero perdido é recomposto), `1.310.100`; recusa dígitos todos iguais, tamanho errado, decimal. Valida na BrasilAPI (reserva ViaCEP). Inexistente/vazio -> usa o CEP do CNPJ (BrasilAPI, reservas Minha Receita e CNPJá) e grava. CEP existente de outra cidade que a do CNPJ -> dúvida. APIs fora do ar -> usa o do card sem afirmar.
- **Valor/produto:** produto por modelo > campanha/fonte/origem > segmento > texto > título; valor do card, senão estimado pela tabela de preços BMax (`?t=2`, coluna "c/ desconto": pv_sp x ICMS do estado ÷ (1−impostos) x multiplicador, **sempre classe 6 e origem Revenda**); 2+ máquinas = acima de R$ 25 mil, 1 = até. Segmento sugerido pelo produto (anúncio de laser -> Laser). Faixa de valor foi tirada do Portal (campo `faixa_de_valor` ainda existe no Pipefy, opcional, sem uso; o token não tem permissão de apagar).
- **Vendedor técnico por município:** `src/data/ibge_area_vendedores_2026-11-30.json` (planilha 17/11 + divisão DDD 14/19 por cidade + DDD 35 = Max); também usado pelo `responsavel.service.js` (robô PCI12B). Cobertura (boxer-sistemas): GO inteiro = Weberson (246), PR sem rep = Patrick (48). "Interno - Cris" = sem representante.

## Incidente da 1a rodada e politica do PCI existente (01/12/2026)
- Na 1a rodada (30/11 20h UTC a 01/12), TODAS as gravacoes de campo (282) voltaram "Acesso negado": o PIPEFY_TOKEN da Vercel e da conta do Ayrton Oliveira, que era "member" (hoje Admin do Pipe). Comentarios, etiqueta e responsavel funcionaram. Efeito: 69 cards com comentario "classificou" sem campo gravado + 31 em duvida. Fix no codigo: falha total nao comenta e nao marca como tratado (agente_pci_falhou, ate 3 tentativas), falha parcial comenta so o gravado, cards parciais sao refeitos.
- Politica: o agente NUNCA apaga um PCI existente (em duvida mantem e avisa); PCI diferente so troca com confianca ALTA (media = mantem, nao altera nada, avisa). (Antes: em duvida limpava o PCI.)
- Regex 12A/12B corrigida (barra invertida perdida pelo shell): scripts com regex devem ser escritos por arquivo, nao por node -e no bash.

## Auditoria, desfazer e e-mails
- Cada gravação vai para `AuditLogs` (usuário `agente-pci`): actions `agente_pci_gravou` / `_avisou` / `_resolvido` / `_ignorou` / `_desfez`; `metadata.desfazer` guarda o valor anterior de cada campo. **Desfazer um card:** `motorPciRunner.desfazer(cardId)` (restaura campos; não apaga comentário/etiqueta). Marca `sim_agente_pci` existe só no modo simulação.
- **Sem e-mail por rodada (André, 01/12/2026):** tudo (alterações, dúvidas, falhas) vai só no resumo diário das 06h. Em modo simulação continua existindo o e-mail só para o André. Variáveis de revisão: `AGENTE_PCI_REVISAO_DESDE` (reanalisa uma vez todo card tratado antes da data) e `AGENTE_PCI_LIMITE_DIA`.
- **Resumo diário:** `/api/cron/agente-pci-resumo` às 09:00 UTC (06h Brasília, junto da rodada da manhã do auditor), resumo do **dia anterior**, para André, marketing@ e lucas.landriny@. Seções: números, inserido, alterado (antes -> depois), informação que faltou (motivos), resolvidos à mão, falhas, não alterados. Sem atividade, não envia. Destinatários por `AGENTE_PCI_EMAIL_RESUMO` (vírgula). Está na agenda do despachante (`soAusente`) e no `vercel.json`.
- `sendEmail` do Resend: passar lista de destinatários como **array** (string com vírgula pode ser recusada) e tratar retorno `false` como falha.

**Why:** o André quer o agente agindo direto, com limite diário, resumo por e-mail e possibilidade de corrigir (por ele ou por mim), e sem mexer em nada fora dos campos definidos.
**How to apply:** antes de mudar o agente, ler este arquivo e `project_bmax_regra_responsavel_do_card.md`; mudança nos campos permitidos = `CAMPOS_GRAVAVEIS` em `motorPciRunner.service.js` + teste de escopo. Nunca ampliar escopo sem pedido do André. Conferir o resumo das 06h antes de aumentar o limite.

## Blindagem por CNPJ (01/12/2026)
- motorPciBlindagem.service.js: antes de classificar, ve se o CNPJ tem OUTRO card RD: BMAX no cache (ativo = blinda; encerrado = blinda por 60 dias, vinculo_dias do Motor) ou negociacao do Portal por revenda/representante recente. A negociacao so define a origem do proprio card quando o card nasceu dela (ate 3 dias); em outro card vale o prazo de 60 dias. Filial: so aviso. Acao do agente: blindado = comentario + Revenda/Representante da dona onde vazio, sem PCI, sem responsavel Boxer, sem mudar de fase; action agente_pci_blindou; secao Blindados no resumo.
