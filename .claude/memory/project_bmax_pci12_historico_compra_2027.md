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
8. O histórico vale pelo **grupo** da revenda (não só pela loja/CNPJ).
9. A regra só se aplica a card **antes de virar venda**; card com venda registrada fica de fora.

**Ainda em aberto:**
- qual fonte usar (boxer-hub ou boxer-bav) e como cruzar a revenda BMax com o cliente (CNPJ; decidido: pelo grupo);
- se há exceção manual e quem pode; como medir o resultado.

Revenda nova ou modelo em lançamento: pela regra 4, sem compra registrada a revenda é pulada (consequência da regra, não foi discutido à parte).

Ver também [[project-bmax-agente-pci-2026-11-30]] e [[project-bav]].

## Levantamento Luitex (07/12/2026, só leitura)
- 15 cards hoje PCI 12A/12B com revenda Luitex: **8 com modelo**, 7 sem modelo (consumíveis/"Outro"). Com a regra, **11 não iriam** se o histórico for por loja (CNPJ) e **9** se for pelo grupo (raiz 51051811).
- 9 dos 15 parecem **registro de venda já feita** (fechados/vendidos, "compra recorrente"), não lead de consumidor (inferência). Nos **6 leads em andamento** normal: bloquearia **2 por loja** (C. D. de Almeida: Hardcut 105X; Evergreen: Hardmig 450/555 MV) e **1 pelo grupo** (Almeida).
- Decidido depois: vale o grupo, e venda registrada fica fora (regras 8 e 9).
- **Fonte que funcionou:** tabela `vendas` do `bsis.db` (CNPJ, código/nome do produto, data, tipo de operação), cópia diária em `Fileserver - Documentos/COMERCIAL/Gestor/Salescope/bsis.db`. Cards: `bmax_pipefy_cache_cards`; data de envio: `bmax_pci12_tracking`/`bmax_pci12a_prazo`.
- Atenção: o mesmo modelo tem vários códigos (220V/380V) e há acessórios com o nome da máquina; casar por modelo exige tabela de equivalência.
- Simulação C. D. de Almeida (Nova Odessa, Hardcut 105X) com as regras de hoje + histórico: em 15/09/2026 a escolhida seria **Comercial Soldas** (Prata, 36,7 km; compra em 24/04), 10ª da ordem; as 9 anteriores (Ultra, VR, Oxi-Rio, 4 lojas Luitex, Eletro Solda, Maqsoldas) sem compra. Rodando em 07/12, seria **Luitex Americana** (grupo comprou em 17/11).
