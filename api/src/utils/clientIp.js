const { ipKeyGenerator } = require('express-rate-limit');

const firstValue = (header) => String(header || '').split(',')[0].trim();

/**
 * Adresse IP du visiteur. Sur Render, l'API est derrière Cloudflare puis un
 * répartiteur : `req.ip` vaut l'adresse du répartiteur, la même pour tout le
 * monde. Cloudflare pose la vraie adresse dans ses propres en-têtes, et écrase
 * ce qu'un client aurait mis à la place.
 */
const clientIp = (req) =>
  firstValue(req.headers['cf-connecting-ip']) ||
  firstValue(req.headers['true-client-ip']) ||
  firstValue(req.headers['x-forwarded-for']) ||
  req.ip ||
  '';

/** Clé d'un compteur de requêtes : une par visiteur (les IPv6 sont regroupées par sous-réseau). */
const rateLimitKey = (req) => ipKeyGenerator(clientIp(req) || 'inconnue');

/** Ce qu'on garde d'une inscription pour pouvoir remonter à son origine. */
const signupTrace = (req) => ({
  signupIp: clientIp(req).slice(0, 64) || null,
  signupIpChain: String(req.headers['x-forwarded-for'] || '').slice(0, 300) || null,
  signupUserAgent: String(req.headers['user-agent'] || '').slice(0, 300) || null,
  signupLanguage: String(req.headers['accept-language'] || '').slice(0, 100) || null,
  // Pays vu par Cloudflare (code à deux lettres), quand l'en-tête est transmis.
  signupCountry: String(req.headers['cf-ipcountry'] || '').slice(0, 2).toUpperCase() || null
});

module.exports = { clientIp, rateLimitKey, signupTrace };
