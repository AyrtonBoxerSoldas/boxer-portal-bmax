---
name: project-bmax-pci12-historico-compra-2027
description: RETOMAR — PCI 12 só para revenda cujo grupo comprou aquele modelo nos últimos 6 meses. Regras fechadas em 07/12/2026, meta ~março/2027, não implementado. Contém o histórico da conversa, o levantamento Luitex e a simulação.
metadata:
  type: project
---

**Estado (07/12/2026): regras decididas, NADA implementado.** Meta: ~março/2027. O André quer retomar em breve. Pendência 58 em `project_bmax_pendencias_atuais.md`.

**Why:** há contatos indo para revendas que nunca compraram certos produtos; elas pegam o contato do consumidor (lead BMax) e vendem máquina de outra marca. Exemplo citado pelo André: **Alugaasolda** (histórico dela ainda NÃO conferido).

## Regras decididas pelo André
1. "Recente" = compra nos últimos **6 meses**.
2. "Aquela máquina" = **mesmo modelo**.
3. **Sem quantidade mínima** por enquanto (confirmado depois de visto o efeito: 1 máquina habilita o grupo por 6 meses).
4. O histórico vale pelo **grupo** da revenda.
5. O motor **pula** a revenda sem histórico e testa a próxima, na ordem das regras do projeto, até uma atender todas.
6. Nenhuma no raio com histórico = **sem revenda próxima** (não amplia o raio).
7. Lead **sem modelo não é distribuído**; o **Auditor** detecta e avisa o responsável para corrigir o card.
8. Só se aplica a card **antes de virar venda**; com venda registrada fica de fora.
9. **Automático**, sem revisão manual de lista: vendas do boxer-hub ou boxer-bav (atualizado diariamente).

## Como é hoje
`revendasNoRaio` (`src/services/motorPci.service.js`): ativa, com classe, raio 50 km; até 3 km vence a mais próxima, depois Diamante > Ouro > Prata, depois distância. Nenhum critério de compra ou produto.

## Levantamento Luitex (07/12/2026, só leitura)
- 15 cards em PCI 12A/12B com revenda Luitex. 9 parecem registro de venda já feita (inferência): ficam fora pela regra 8.
- **6 leads em andamento:** pelo grupo, **só 1 não deveria ter ido**: C. D. de Almeida Costa (Hardcut 105X). Por loja seriam 2 (também Evergreen, Hardmig 450/555 MV; o grupo tinha comprado a 555).
- Os outros: Alpha (Alumig 400 DP), Parisotti, Fibertechnic e Departamento Compras (Hardmig 325 Flex) passam.
- Limites: só cards hoje em 12A/12B que citam Luitex; não conferido se a Luitex recebeu o contato dos 12B; vendas até 04/12.

## Simulação: C. D. de Almeida (Nova Odessa/SP, Hardcut 105X)
- Em 15/09/2026, com histórico: **Comercial Soldas** (Prata, 36,7 km, compra em 24/04), 10ª da ordem. Antes dela, sem compra: Ultra (Ouro 28 km), VR, Oxi-Rio, 4 lojas Luitex (4,5 a 12,4 km), Eletro Solda, Maqsoldas.
- Rodando em 07/12: **Luitex Americana** (grupo comprou em 17/11).
- Sem a regra nova, a ordem atual já daria Ultra, não Luitex; não conferido por que o card está com a Luitex. Usa cadastro de revendas de hoje.

## Notas técnicas para implementar
- Fonte testada: tabela `vendas` do `bsis.db` (cnpj, código/nome do produto, data, tipo_operacao), cópia diária em `Fileserver - Documentos/COMERCIAL/Gestor/Salescope/bsis.db`. A Vercel não lê esse arquivo: falta definir como o Portal recebe o dado.
- Grupo: campo `grupo` de `comercial_revendas_bmax` + raiz do CNPJ.
- Cards: `bmax_pipefy_cache_cards` (campo `m_quina_de_interesse`, lista); data de envio: `bmax_pci12_tracking` / `bmax_pci12a_prazo`.
- Mesmo modelo tem vários códigos (220V/380V) e há acessórios com o nome da máquina: precisa tabela de equivalência modelo do Pipefy x códigos.

## Ainda em aberto
- Fonte definitiva (hub ou BAV) e como chega ao Portal.
- Card com mais de um modelo (no levantamento, considerei que basta um).
- Exceção manual (existe? quem pode?).
- Como medir: lead entregue x compra/venda do modelo depois.
- Se a regra vale só na escolha inicial ou também nos PCI 12 já distribuídos.

Ver também [[project-bmax-agente-pci-2026-11-30]] e [[project-bav]].
