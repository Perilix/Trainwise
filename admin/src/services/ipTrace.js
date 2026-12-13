const dns = require('dns').promises;
const net = require('net');

// Service public de localisation d'adresse IP (ville approximative, opérateur).
// Remplaçable par IP_LOOKUP_URL, où `{ip}` est remplacé par l'adresse.
const LOOKUP_URL = process.env.IP_LOOKUP_URL || 'https://ipwho.is/{ip}';

const withTimeout = (promise, ms) =>
  Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);

const isPrivate = (ip) =>
  /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|::1$|f[cd]|fe80)/i.test(ip);

/** Ville, pays, opérateur d'une adresse IP, ou `null` si le service ne répond pas. */
async function locate(ip) {
  if (!net.isIP(ip) || isPrivate(ip)) return null;
  try {
    const res = await fetch(LOOKUP_URL.replace('{ip}', encodeURIComponent(ip)), { signal: AbortSignal.timeout(4000) });
    const data = await res.json();
    if (!res.ok || data.success === false) return null;
    const connection = data.connection || {};
    return {
      country: data.country || null,
      countryCode: data.country_code || null,
      region: data.region || null,
      city: data.city || null,
      latitude: typeof data.latitude === 'number' ? data.latitude : null,
      longitude: typeof data.longitude === 'number' ? data.longitude : null,
      isp: connection.isp || null,
      org: connection.org || null,
      domain: connection.domain || null,
      asn: connection.asn || null,
      lookedUpAt: new Date()
    };
  } catch {
    return null;
  }
}

/** Nom de machine associé à l'adresse (souvent le fournisseur d'accès ou l'hébergeur). */
async function reverseName(ip) {
  if (!net.isIP(ip) || isPrivate(ip)) return null;
  const names = await withTimeout(dns.reverse(ip).catch(() => null), 2500);
  return names && names.length ? names[0] : null;
}

// Hébergeurs et services d'anonymisation : une inscription qui en vient n'est
// pas quelqu'un sur son téléphone ou sa box.
const DATACENTER = /amazon|aws|google cloud|google llc|microsoft|azure|digitalocean|ovh|hetzner|scaleway|online s\.?a|linode|akamai|vultr|contabo|oracle|cloudflare|leaseweb|m247|datacamp|hosting|server|vpn|proxy|tor\b|colo/i;

/** Nature probable de la connexion, déduite de l'opérateur et du nom de machine. */
function connectionKind(geo, hostname) {
  const text = [geo?.isp, geo?.org, geo?.domain, hostname].filter(Boolean).join(' ');
  if (!text) return null;
  return DATACENTER.test(text) ? 'Serveur, hébergeur ou VPN' : 'Accès internet classique (box, mobile, entreprise)';
}

/** Ce qu'était le logiciel qui a fait l'inscription, lisible par un humain. */
function describeAgent(userAgent) {
  const ua = String(userAgent || '');
  if (!ua) return null;
  if (/HeadlessChrome|Puppeteer|Playwright|PhantomJS|Selenium/i.test(ua)) return 'Navigateur piloté par un robot';
  if (!/Mozilla/i.test(ua)) {
    if (/curl|wget|python|node|axios|undici|go-http|java\/|postman|insomnia|httpie/i.test(ua)) return 'Script ou outil en ligne de commande';
    if (/okhttp|Dalvik|Expo/i.test(ua)) return 'App mobile Android (probable)';
    if (/CFNetwork|Darwin/i.test(ua)) return 'App mobile iPhone (probable)';
  }
  const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : null;
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null;
  if (browser || os) return ['Navigateur', browser, os ? `sur ${os}` : null].filter(Boolean).join(' ');
  return 'Logiciel non reconnu';
}

module.exports = { locate, reverseName, connectionKind, describeAgent };
