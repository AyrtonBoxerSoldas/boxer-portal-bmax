---
name: feedback-bmax-sessoes-paralelas
description: Mais de uma sessão (Claude/pessoas) mexe no repo do Portal BMax ao mesmo tempo; produção = GitHub main. Juntar antes de publicar, nunca descartar trabalho alheio, simular produção a partir do GitHub.
metadata:
  type: feedback
---

Em 02-04/12/2026 outra sessão trabalhou no mesmo repositório (`boxer-portal-bmax`) enquanto esta estava parada: dezenas de commits locais, 12 commits no GitHub (cópias com outros hashes) e uma alteração NÃO commitada em `src/services/revendaLeads.service.js` que não era desta sessão.

**Why:** o André usa várias sessões em paralelo e o Ayrton também contribui; o que roda em produção é o GitHub `main` (push = deploy na Vercel), não a cópia local. Uma simulação feita com a cópia local pode não refletir a produção.

**How to apply:**
- Antes de investigar "o que a produção faz": `git fetch` e comparar `HEAD` com `origin/main`; se diferirem, simular a partir de uma cópia do GitHub (`git worktree add --detach <scratch>/prod origin/main` + junction de `node_modules` + `.env`).
- Antes de qualquer push: `git fetch`, `git merge origin/main` (nunca rebase/force), resolver conflitos, rodar `npx jest`, só então push (com o OK do André).
- Alteração não commitada que não é sua: guardar o diff em arquivo, `git stash push -- <arquivo>`, juntar, comparar e só descartar se for idêntica; nunca incluir no seu commit.
- Commitar só os seus arquivos (`git add <arquivos>`), nunca `git add -A` no repo inteiro.
- Ver também [[feedback-bmax-scripts-locais-e-crons]] e [[project-bmax-agente-pci-2026-11-30]].
