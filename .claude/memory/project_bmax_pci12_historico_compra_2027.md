---
name: project-bmax-pci12-historico-compra-2027
description: Evolução 2027 (meta ~março/2027) — distribuir lead PCI 12 só para revenda com histórico recente de compra daquela máquina, e transformar isso em processo. Regras principais decididas em 07/12/2026; não implementado.
metadata:
  type: project
---

Pedido do André em 07/12/2026: encontrar uma solução para **distribuir leads PCI 12 apenas para revendas que de fato tenham histórico recente de compra daquela máquina**, e transformar isso em **processo**. Meta: implementar por volta de **março/2027**.

**Why:** hoje há contatos indo para revendas que nunca compraram certos produtos. A revenda pega o contato do consumidor (lead BMax) e vende máquina de outra marca. Na avaliação do André, isso "com certeza não vai dar certo". Exemplo citado por ele: **Alugaasolda** (o histórico de compra dela ainda NÃO foi conferido nos dados).

**Como é hoje** (`revendasNoRaio` em `src/services/motorPci.service.js`, visto em 07/12/2026): revenda ativa, com classe, dentro do raio (50 km); até 3 km vence a mais próxima, depois classe (Diamante > Ouro > Prata) e distância. **Nenhum critério de compra ou de produto.**

**Dados para a solução:** o André aponta que o BAV tem várias informações-chave (vendas por cliente, produto e data, base `bsis.db`, repo Tekweld/bav-boxer). O Portal também lê notas do ZEN (`vendasZen`, `bmax_venda_nf_item`). Confirmar cobertura e atualização antes de usar.

**Regras DECIDIDAS pelo André (07/12/2026):**
1. "Recente" = compra nos últimos **6 meses**.
2. "Aquela máquina" = **mesmo modelo**.
3. **Sem quantidade mínima** por enquanto.
4. O motor **pula automaticamente** a revenda sem histórico e testa a próxima, na ordem das regras do projeto, até achar uma que atenda **todas** as regras, incluindo a compra recente.
5. **Ninguém revisa lista de habilitadas manualmente:** é automático, a partir das vendas que já existem no **boxer-hub ou boxer-bav** (atualizado diariamente).
6. Nenhuma revenda no raio com histórico = tratar como **sem revenda próxima** (não amplia o raio).
7. Lead **sem o modelo da máquina não é distribuído**. O **Auditor** precisa detectar isso e avisar que há erro de preenchimento, para o responsável rever o card e resolver.

**Ainda em aberto:**
- qual fonte usar (boxer-hub ou boxer-bav) e como cruzar a revenda BMax com o cliente (CNPJ; filiais e grupo);
- se há exceção manual e quem pode; como medir o resultado.

Revenda nova ou modelo em lançamento: pela regra 4, sem compra registrada a revenda é pulada (consequência da regra, não foi discutido à parte).

Ver também [[project-bmax-agente-pci-2026-11-30]] e [[project-bav]].
