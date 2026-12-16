const { Op } = require("sequelize");
const { RateLimitHit } = require("../database");
const { logger } = require("../logger");

// Rate limiting persistido em Postgres (tabela RateLimitHits), compartilhado entre
// todas as instâncias serverless da Vercel — substitui o antigo contador em memória
// (Map por processo), que não protegia de verdade sob múltiplas instâncias frias
// rodando em paralelo (cada uma contava separado, então o limite real efetivo podia
// ser maior que o configurado).
//
// `failClosed` (varredura de segurança, 2026-12-11, item M2): por padrão, erro no
// banco deixa passar (next()) — correto pra rotas não-sensíveis (não queremos que
// um soluço no Postgres derrube o app inteiro). Nas rotas realmente sensíveis
// (login, saque) isso é perigoso: quem consegue degradar o banco (ou explorar
// qualquer erro) derruba a própria proteção. `failClosed: true` responde 503 em
// vez de deixar passar nesses casos.
//
// `key` (opcional): função (req) => string pra contar por algo além do IP — ex.:
// por username no login, pra um atacante com vários IPs não conseguir testar
// senhas ilimitadas contra UMA conta só. Reaproveita a mesma tabela/coluna
// ip_address (sem migration nova: o projeto não usa sequelize-cli), só com um
// bucket próprio pra não colidir com a contagem por IP.
function createRateLimiter({ windowMs, max, message, bucket, failClosed = false, key = null }) {
    return async function rateLimit(req, res, next) {
        const chave = key ? key(req) : (req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip);
        if (!chave) return next(); // sem chave pra contar (ex.: username ausente do body) — nada a limitar aqui
        const windowStart = new Date(Date.now() - windowMs);

        try {
            // Auto-limpeza: remove hits fora da janela para este bucket/chave a cada
            // checagem, sem precisar de cron separado para manter a tabela pequena.
            await RateLimitHit.destroy({
                where: { bucket, ip_address: chave, created_at: { [Op.lt]: windowStart } }
            });

            const count = await RateLimitHit.count({ where: { bucket, ip_address: chave } });
            if (count >= max) {
                return res.status(429).json({ error: message });
            }

            await RateLimitHit.create({ bucket, ip_address: chave });
            next();
        } catch (err) {
            if (failClosed) {
                logger.error({ message: "Erro no rate limiter (rota sensível) — bloqueando por segurança", bucket, error: err.message });
                return res.status(503).json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." });
            }
            // Falha no rate limiter não deve derrubar a rota protegida — loga e deixa passar.
            logger.error({ message: "Erro no rate limiter, permitindo requisição", bucket, error: err.message });
            next();
        }
    };
}

const loginRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: "Muitas tentativas de login. Tente novamente em 15 minutos.",
    bucket: "login",
    failClosed: true
});

// Segunda camada, por conta (não por IP) — mesmo padrão de loginRateLimit, mas
// contando por username. Um atacante com muitos IPs (ou atrás de um proxy
// rotativo) ainda fica limitado a 10 tentativas/15min contra a MESMA conta.
const loginPorContaRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: "Muitas tentativas de login para este usuário. Tente novamente em 15 minutos.",
    bucket: "login-conta",
    failClosed: true,
    key: (req) => {
        const username = req.body?.username;
        return typeof username === "string" && username.trim() ? username.trim().toLowerCase() : null;
    }
});

const forgotPasswordRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: "Muitas solicitações de redefinição de senha. Tente novamente em 15 minutos.",
    bucket: "forgot-password"
});

// Para ações sensíveis autenticadas (saques, sync com RD Station, recálculo de
// cashback) — mais permissivo que login/forgot-password pois é uso legítimo
// repetido por admins/revendas, só limita abuso/automação descontrolada.
// failClosed: true (M2) — inclui a rota de saque, citada explicitamente no
// relatório; as demais rotas que reaproveitam este limiter já exigem
// authenticate+authorize antes, então bloquear por segurança em caso de erro
// no banco não abre uma brecha nova, só é mais conservador.
const sensitiveActionRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: "Muitas requisições em pouco tempo. Tente novamente em alguns minutos.",
    bucket: "sensitive",
    failClosed: true
});

module.exports = { createRateLimiter, loginRateLimit, loginPorContaRateLimit, forgotPasswordRateLimit, sensitiveActionRateLimit };
