---
name: project-bmax-agente-pci-2026-11-30
description: Agente PCI (no ar desde 30/11/2026, modo gravar) - classifica sozinho os leads da fase Lead do Pipefy e grava campos, comentario, etiqueta e responsavel. Estado final de 01/12/2026 - blindagem por CNPJ (card vai para Perdidos), reanalise de cards Incompletos, CEP, resumo diario em tabela com planilha, limite 50/dia, chaves da Vercel, o que NAO faz.
metadata:
  type: project
---

# Agente PCI (etapa 2 do motor) — estado em 01/12/2026

**O que é:** robô do Portal que olha os cards da fase **Lead** do pipe CRM BOXER SOLDAS (cache `bmax_pipefy_cache_cards`), aplica o motor de PCI (regra do `bmax-motor`: raio 50 km, corte R$ 25.000, Diamante>Ouro>Prata) e grava no card. Roda a cada 10 min dentro do despachante (`/api/cron/despachante`). Modo atual: **`gravar`** (desde 30/11/2026).

**Código** (`src/services`, testes ao lado de cada arquivo): `motorPci.service.js` (regra pura, `normalizarCep`, `precoFinalClasse6`), `motorPciDados.service.js` (CNPJ/CEP/cobertura/preços, `analisarCard`, `resolverCep`), `motorPciBlindagem.service.js` (blindagem por CNPJ), `motorPciAgente.service.js` (plano de gravação, puro), `motorPciRunner.service.js` (executor, chave, limites, desfazer), `agentePciResumo.service.js` (resumo diário + planilha + aviso ao representante).

## Chaves e variáveis (Vercel, Production)
- `AGENTE_PCI_MODO`: `desligado` (padrão) | `simulacao` | `gravar` (hoje `gravar`). Só vale no deploy seguinte. Para desligar: `desligado` + redeploy.
- **Limite diário: 50 cards alterados/dia** (dia de Brasília), 20 por ciclo, mais novos primeiro. `AGENTE_PCI_LIMITE_DIA` muda; `AGENTE_PCI_LIMITE_ATE` (ISO) faz o limite alto valer só até a data e depois volta sozinho a 50. Ignorados e renovação silenciosa não contam.
- **Temporárias da revisão geral de 01/12 (remover quando terminar):** `AGENTE_PCI_REVISAO_DESDE=2026-12-01T14:33:08Z` (reanalisa uma vez todo card tratado antes da data), `AGENTE_PCI_LIMITE_DIA=150`, `AGENTE_PCI_LIMITE_ATE=2026-12-02T03:00:00Z`.
- `AGENTE_PCI_GO_LIVE` (padrão 2026-11-30): Responsável só é gravado em card criado a partir da data. `AGENTE_PCI_EMAIL_RESUMO` (lista), `AGENTE_PCI_ETIQUETA_BLINDADO_ID` (opcional, etiqueta de blindado; sem ela só comenta).

## O que ele mexe (trava de escopo no código)
PCI, Revenda/Loja, Representante, Segmento de produto, CEP (`cep`, campo numérico criado em 30/11), Estado, Cidade, Classe de preço (PCI 12 = Classe 6), **Responsável** (assignee via `updateCard assignee_ids`), etiqueta **⚠ Incompleto** (id 318218387; só ela, preservando as outras) e comentário (começa com 🤖). **Exceção só do lead blindado:** Motivo de perda, Observação da perda e **mudança de fase** para Perdidos | Sem Perfil. Nunca mexe em valor, contato, nome, anexos.

## Regras
- Só fase **Lead**; relê o card ao vivo antes de gravar. Precisa de CNPJ de 14 dígitos (sem ele o card espera; aparece como ação manual no resumo).
- **Não toca** lead de revenda (etiqueta RD: BMAX no próprio card; criado no Portal por revenda/representante ou pelo ADM em nome de revenda) nem interesse "revenda". **Nunca grava 12A/12B**; card já em 12A/12B é ignorado. PCI 12 -> responsável André, classe 6, o robô de 48 h úteis segue.
- **PCI que já existe:** o agente NUNCA apaga. Em dúvida mantém o PCI e avisa; PCI diferente só é trocado com confiança ALTA (média = mantém, não altera nada, avisa).
- **Dúvida:** PCI não definido, etiqueta ⚠ Incompleto, comentário com o motivo. **Reanálise:** card em dúvida volta quando alguém o altera (updated_at do cache > último aviso). Corrigiram CNPJ/cidade/produto -> classifica, comenta e tira a etiqueta. **Preencheram o PCI à mão -> o agente MANTÉM o PCI e completa os demais campos** (revenda, representante, CEP...), tira a etiqueta e comenta; se ainda falta dado, só tira a etiqueta. Mesmo motivo: não repete comentário. Atraso: o agente lê o cache do Portal (atualiza até 30 min em uso ou nos robôs), então ação manual pode demorar a ser vista (melhoria possível: forçar atualização incremental antes do ciclo).
- **Falha de gravação:** total = não comenta, não marca como tratado, registra `agente_pci_falhou` e tenta de novo (até 3x, 30 min); parcial = comenta só o que gravou; cards parciais são refeitos.
- **CEP** (campo numérico, qualquer formato): só dígitos, espaços ao redor, `01310-100`, `1310100` (zero recomposto), `1.310.100`; recusa dígitos iguais, tamanho errado, decimal. Valida na BrasilAPI (reserva ViaCEP); inexistente/vazio -> CEP do CNPJ (BrasilAPI, Minha Receita, CNPJá); CEP de outra cidade que a do CNPJ -> dúvida.
- **Valor/produto:** produto por modelo > campanha/fonte/origem > segmento > texto > título; valor do card, senão tabela BMax `?t=2` coluna "c/ desconto" (pv_sp x ICMS do estado ÷ (1−impostos) x multiplicador, **sempre classe 6 e origem Revenda**); 2+ máquinas = acima de R$ 25 mil, 1 = até. Segmento sugerido pelo produto (anúncio de laser -> Laser). "Faixa de valor" foi tirada do Portal (campo `faixa_de_valor` ainda no Pipefy, opcional, sem uso; só o admin do pipe apaga).
- **Vendedor técnico por município:** `src/data/ibge_area_vendedores_2026-11-30.json` (planilha 17/11 + DDD 14/19 por cidade + DDD 35 = Max), usado também por `responsavel.service.js` (PCI12B). Cobertura: GO inteiro = Weberson, PR sem rep = Patrick. "Interno - Cris" = sem representante.

## Blindagem por CNPJ (01/12/2026)
Regra do projeto: lead que revenda/representante já inseriu pelo Portal (RD: BMAX) é da revenda; a Boxer não atende (política: não vende direto ao consumidor). Antes de classificar, o agente vê se o CNPJ tem **outro card RD: BMAX**: ativo = blinda; encerrado (Venda Efetiva, Perdidos, Entrega Técnica) = blinda por **60 dias** (`vinculo_dias` do Motor); ou negociação do Portal por revenda/rep dentro de 60 dias. A negociação só define a origem do próprio card se ele nasceu dela (até 3 dias). Filial (mesma raiz de CNPJ): só aviso.
**Ação (decisão do André):** PCI = **Sem PCI**; Revenda/Loja e Representante da dona (cadastro da revenda se o card BMAX não traz); **Responsável = André Coelho**; motivo de perda `CONSUMIDOR FINAL/ INDICADO A REVENDA` + observação; comentário completo (empresa, CNPJ, contato, máquina, aplicação, última conversa, link do card da revenda, **mensagem sugerida ao cliente**); **move para Perdidos | Sem Perfil** (id 343661000). Desfazer devolve ao Lead (343660995). Depois de 60 dias o card continua no André/Perdidos, só perde a etiqueta (sem automação). Hoje: 0 blindados entre os 133 Leads. Responder direto ao cliente da IA (campo `id_conversa`) ficou indefinido: só a mensagem sugerida no comentário.

## E-mails
- **Sem e-mail por rodada.** Tudo vai no **resumo diário às 06h** (09:00 UTC, `/api/cron/agente-pci-resumo`, na agenda do despachante e no `vercel.json`), dia anterior, para André, marketing@ e lucas.landriny@. Formato (01/12): e-mail **curto em tabela** (um card por linha, campos ✔ preencheu / ✎ alterou / — não mexeu; dúvidas com motivo curto; blindados; falhas; ignorados em uma linha; seção **Ação manual: cards em Lead sem CNPJ válido**) + **planilha Excel anexa** com o detalhe (Alterações campo a campo com antes/depois, Cards x campos, Em dúvida, Blindados, Sem CNPJ, Resolvidos à mão, Não alterados, Falhas). Um card = um registro (último do dia; tentativa refeita não vira falha). Sem atividade e sem pendência manual, não envia.
- **Aviso ao representante:** um e-mail por representante por dia, no mesmo horário, só dele, com os leads blindados encaminhados à revenda (cliente, pedido, revenda, links). Sem e-mail cadastrado vai para a lista de retorno. Só no resumo das 06h.
- `sendEmail` (Resend): destinatários como **array**; retorno `false` = falha; anexos em `opcoes.anexos` ([{filename, content Buffer}]). Resumo "parcial de hoje" sob demanda: `enviarResumoDiario({ dia: "hoje", desde, para })`.

## Auditoria e desfazer
`AuditLogs` (usuário `agente-pci`): `agente_pci_gravou` / `_avisou` / `_blindou` / `_resolvido` / `_ignorou` / `_falhou` / `_desfez`; `metadata.desfazer` guarda o valor anterior de cada campo (e `faseOrigem`). **Desfazer um card:** `motorPciRunner.desfazer(cardId)` (restaura campos, devolve à fase de origem se foi blindado; não apaga comentário/etiqueta nem reverte o assignee). Marca `sim_agente_pci` só no modo simulação.

## Incidente da 1ª rodada (30/11 a 01/12)
Todas as gravações de campo (282) voltaram "Acesso negado": o `PIPEFY_TOKEN` da Vercel é da conta do Ayrton Oliveira, que era "member" (hoje **Admin do Pipe**). 69 cards ficaram com comentário "classificou" sem campo gravado; corrigido com a política de falha acima e refeitos em 01/12. Lições: script com regex não vai por `node -e` no bash (barra invertida some): escrever em arquivo; o horário de `createdAt` do `AuditLogs` vem em UTC puro no banco.

**Why:** o André quer o agente agindo direto, com limite diário, resumo claro e possibilidade de corrigir (por ele ou por mim), sem mexer fora dos campos definidos e respeitando a blindagem da revenda.
**How to apply:** antes de mudar o agente, ler este arquivo e `project_bmax_regra_responsavel_do_card.md`. Campos permitidos = `CAMPOS_GRAVAVEIS` (+ `CAMPOS_BLINDADO` só no blindado) em `motorPciRunner.service.js` + teste de escopo; nunca ampliar escopo sem pedido do André. Conferir o resumo das 06h antes de aumentar o limite. Push e deploy só com confirmação.

## 04/12/2026
- O agente atua nas fases **Lead e Em contato** (`FASES_AGENTE`; o desfazer de um blindado devolve à fase de origem). Acrescenta a etiqueta `RD: Indústria` (318205346) nos leads Boxer que classifica, **sem remover nenhuma outra**. Em produção desde o deploy 359b829.
