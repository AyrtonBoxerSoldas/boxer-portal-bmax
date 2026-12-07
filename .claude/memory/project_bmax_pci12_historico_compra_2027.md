---
name: project-bmax-pci12-historico-compra-2027
description: Evolução 2027 (meta ~março/2027) — distribuir lead PCI 12 só para revenda com histórico recente de compra daquela máquina, e transformar isso em processo. Aberto, sem solução definida.
metadata:
  type: project
---

Pedido do André em 07/12/2026: encontrar uma solução para **distribuir leads PCI 12 apenas para revendas que de fato tenham histórico recente de compra daquela máquina**, e transformar isso em **processo**. Meta: implementar por volta de **março/2027**.

**Why:** hoje há contatos indo para revendas que nunca compraram certos produtos. A revenda pega o contato do consumidor (lead BMax) e vende máquina de outra marca. Na avaliação do André, isso "com certeza não vai dar certo". Exemplo citado por ele: **Alugaasolda** (o histórico de compra dela ainda NÃO foi conferido nos dados).

**Como é hoje** (`revendasNoRaio` em `src/services/motorPci.service.js`, visto em 07/12/2026): revenda ativa, com classe, dentro do raio (50 km); até 3 km vence a mais próxima, depois classe (Diamante > Ouro > Prata) e distância. **Nenhum critério de compra ou de produto.**

**Dados para a solução:** o André aponta que o BAV tem várias informações-chave (vendas por cliente, produto e data, base `bsis.db`, repo Tekweld/bav-boxer). O Portal também lê notas do ZEN (`vendasZen`, `bmax_venda_nf_item`). Confirmar cobertura e atualização antes de usar.

**A definir com o André (nada decidido):**
- o que conta como "recente" (6, 12 meses?);
- "aquela máquina" = mesmo modelo, mesma família ou categoria; quantidade mínima;
- como cruzar a revenda BMax com o cliente do BAV (CNPJ; filiais e grupo);
- o que fazer quando nenhuma revenda no raio tem histórico (outra revenda mais longe, 12B, representante, venda direta);
- revenda nova ou lançamento sem histórico;
- onde a regra entra (motor/Agente PCI, robô de 48 h, escolha manual) e quem pode abrir exceção;
- rotina de processo: quem revisa a lista de revendas habilitadas por produto, com que frequência, e como medir (lead entregue x compra da máquina na Boxer depois).

Ver também [[project-bmax-agente-pci-2026-11-30]] e [[project-bav]].
