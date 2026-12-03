const { ESPACES } = require('../config/prospectionDb');
const { Contact, Ordre, Journal, AgentEtat, Ronde, Boite } = require('../models/prospection');
const zoho = require('./zoho');
const modeles = require('./modeles');
const ia = require('./ia');

// Le chef de bureau : il exécute les ordres dès qu'ils arrivent, en deux files pour qu'une longue recherche
// ne retarde jamais un mail. File mail (Zoho) : Facteur, Écho, relève d'Allô. File IA (Claude) : Radar,
// fiches d'appel d'Allô, Messager, Scribe. Il relève aussi les boîtes toutes les 10 minutes, passe en
// « Envoyé » les mails programmés partis et lance la recherche de coachs chaque lundi matin.

const TZ = 'Europe/Paris';
const MIN = 60000;
const PAS = 20 * MIN;
// Fenêtres d'envoi, heure de Paris. Premiers mails : en semaine, dès 7 h pour Julien (boîte d'Hugo neuve : 15 par jour, 8 h → 12 h 40).
// Relances de Julien : tous les jours de 7 h à 20 h. Facteur et Écho partagent le même calendrier, un mail toutes les 20 min.
const FENETRES = {
  premier: { julien: { debut: 7 * 60, fin: 18 * 60 + 20, weekend: false }, hugo: { debut: 8 * 60, fin: 12 * 60 + 40, weekend: false } },
  relance: { julien: { debut: 7 * 60, fin: 20 * 60, weekend: true }, hugo: { debut: 8 * 60, fin: 12 * 60 + 40, weekend: false } }
};
const RELEVE = 10 * MIN;
const EXECUTES = [{ agent: 'facteur', action: { $in: ['programmer', 'reprogrammer'] } }, { agent: 'echo', action: { $in: ['relancer', 'replanifier'] } }, { agent: 'allo', action: 'relever' }];
const NOMS = { facteur: 'Facteur', echo: 'Écho', allo: 'Allô', radar: 'Radar', messager: 'Messager', scribe: 'Scribe' };
const EXECUTES_IA = [{ agent: 'radar', action: { $in: ['chercher', 'consigne'] } }, { agent: 'allo', action: 'preparer_appel' },
  { agent: 'messager', action: 'contacter' }, { agent: 'scribe', action: 'raconter' }];
// Une consigne libre donnée à un autre agent n'a pas d'exécutant : on le dit plutôt que de la laisser en attente.
const SANS_EXECUTANT = { action: 'consigne', agent: { $ne: 'radar' } };

/* --- Heure de Paris --- */
function heureParis(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(d).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, j: +p.day, h: +p.hour, mi: +p.minute, wd: p.weekday };
}
function dateParis(y, m, j, h, mi) {
  let t = Date.UTC(y, m - 1, j, h, mi);
  for (let i = 0; i < 2; i++) { const p = heureParis(new Date(t)); t -= Date.UTC(p.y, p.m - 1, p.j, p.h, p.mi) - Date.UTC(y, m - 1, j, h, mi) }
  return new Date(t);
}
const z2 = n => String(n).padStart(2, '0');
const horaireZoho = d => { const p = heureParis(d); return `${z2(p.m)}/${z2(p.j)}/${p.y} ${z2(p.h)}:${z2(p.mi)}:00` };
const jourFr = d => d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', timeZone: TZ });
const heureFr = d => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
const ouvre = p => p.wd !== 'Sat' && p.wd !== 'Sun';

// Les n prochains créneaux libres du bureau : un toutes les 20 min, après le dernier mail déjà programmé
// (premier mail ou relance). « sauf » écarte des contacts dont on déplace justement la relance.
async function creneaux(espace, n, fenetre = FENETRES.premier[espace], sauf = []) {
  const maintenant = new Date();
  const [premier, relance] = await Promise.all([
    Contact.findOne({ espace, _id: { $nin: sauf }, statut: 'Programmé', envoyeLe: { $gte: maintenant } }).sort({ envoyeLe: -1 }).select('envoyeLe').lean(),
    Contact.findOne({ espace, _id: { $nin: sauf }, statut: 'Relancé', relanceEnvoyeeLe: { $gte: maintenant } }).sort({ relanceEnvoyeeLe: -1 }).select('relanceEnvoyeeLe').lean()
  ]);
  let t = Math.max(Date.now() + 15 * MIN, premier ? +premier.envoyeLe + PAS : 0, relance ? +relance.relanceEnvoyeeLe + PAS : 0);
  const { debut, fin, weekend } = fenetre, out = [];
  while (out.length < n) {
    const p = heureParis(new Date(t)), min = p.h * 60 + p.mi;
    if ((!weekend && !ouvre(p)) || min > fin) {
      const demain = heureParis(new Date(+dateParis(p.y, p.m, p.j, 12, 0) + 24 * 3600e3));
      t = +dateParis(demain.y, demain.m, demain.j, Math.floor(debut / 60), debut % 60);
    } else if (min < debut) {
      t = +dateParis(p.y, p.m, p.j, Math.floor(debut / 60), debut % 60);
    } else { out.push(new Date(t)); t += PAS }
  }
  return out;
}

/* --- Outils --- */
const emailDe = c => /@/.test(c.contact || '') ? c.contact.trim().toLowerCase() : null;
const ajouterNote = (c, texte) => (c.notes ? `${c.notes} · ` : '') + `${jourFr(new Date())} : ${texte}`;
const etat = (espace, agent, data) => AgentEtat.findOneAndUpdate({ espace, agent }, { ...data, majLe: new Date() }, { upsert: true });
const journal = (espace, agent, texte) => Journal.create({ espace, agent, texte: texte.slice(0, 200) });
// « 2 mails programmés » : chaque mot de l'expression prend le pluriel.
const pluriel = (n, expr) => `${n} ${n > 1 ? expr.split(' ').map(m => m + 's').join(' ') : expr}`;
const visible = message => Object.assign(new Error(message), { visible: true });

/* --- Facteur : premiers mails programmés --- */
async function programmer(ordre, boite, avancer) {
  const contacts = await Contact.find({ _id: { $in: ordre.cibles.map(c => c.contactId) }, espace: ordre.espace }).lean();
  const sautes = [], faits = [];
  const cibles = contacts.filter(c => {
    if (c.statut !== 'À envoyer') { sautes.push(`${c.nom} (déjà ${c.statut.toLowerCase()})`); return false }
    if (!emailDe(c)) { sautes.push(`${c.nom} (pas d'email)`); return false }
    return true;
  });
  const slots = await creneaux(ordre.espace, cibles.length);
  for (const [i, c] of cibles.entries()) {
    await avancer(i, cibles.length, 3, `Programme ${c.nom}`);
    const m = modeles.premierMail(ordre.espace, c);
    try {
      await zoho.api(boite, 'post', '/messages', { body: { fromAddress: boite.email, toAddress: emailDe(c), subject: m.sujet, content: m.html,
        mailFormat: 'html', isSchedule: true, scheduleType: 6, timeZone: TZ, scheduleTime: horaireZoho(slots[faits.length]) } });
    } catch (e) { sautes.push(`${c.nom} (${erreurZoho(e)})`); continue }
    const quand = slots[faits.length];
    await Contact.updateOne({ _id: c._id }, { statut: 'Programmé', envoyeLe: quand, modele: m.modele,
      notes: ajouterNote(c, `premier mail programmé le ${jourFr(quand)} à ${heureFr(quand)}`) });
    faits.push(quand);
  }
  if (!faits.length && sautes.length) throw visible(`Aucun mail programmé. ${sautes.join(', ')}.`);
  const plage = faits.length === 1 ? ` pour le ${jourFr(faits[0])} à ${heureFr(faits[0])}`
    : faits.length ? `, du ${jourFr(faits[0])} ${heureFr(faits[0])} au ${jourFr(faits.at(-1))} ${heureFr(faits.at(-1))}` : '';
  return `${pluriel(faits.length, 'mail programmé')}${plage}.${sautes.length ? ` Sautés : ${sautes.join(', ')}.` : ''}`;
}

/* --- Facteur : remplacer les premiers mails déjà programmés par le modèle du jour, à la même heure --- */
// Zoho refuse au-delà d'environ 96 mails programmés par heure glissante : on s'arrête à 85 par ordre.
const LOT_REPROGRAMMER = 85;
async function reprogrammer(ordre, boite, avancer) {
  const { outbox } = await zoho.dossiers(boite);
  const enAttente = (await zoho.api(boite, 'get', '/messages/view', { params: { folderId: outbox, limit: 200 } }) || [])
    .filter(m => !/^re\s*:/i.test(m.subject || '')).map(m => ({ ...m, a: adresse(String(m.toAddress || '').replace(/&lt;|&gt;/g, ' ')) }));
  const bientot = new Date(Date.now() + 10 * MIN);
  const contacts = await Contact.find({ espace: ordre.espace, statut: 'Programmé', envoyeLe: { $gt: bientot }, contact: /@/ }).sort({ envoyeLe: 1 }).lean();
  const aFaire = contacts.filter(c => c.modele !== modeles.premierMail(ordre.espace, c).modele);
  if (!aFaire.length) throw visible('Tous les premiers mails programmés sont déjà au bon modèle.');
  const lot = aFaire.slice(0, LOT_REPROGRAMMER), faits = [], sautes = [];
  for (const [i, c] of lot.entries()) {
    await avancer(i, lot.length, 3, `Reprogramme ${c.nom}`);
    const anciens = enAttente.filter(m => m.a === emailDe(c));
    if (!anciens.length) { sautes.push(`${c.nom} (introuvable dans la boîte d'envoi)`); continue }
    const m = modeles.premierMail(ordre.espace, c);
    try {
      // On programme le nouveau d'abord, puis on retire l'ancien : au pire un doublon visible, jamais un mail perdu.
      await zoho.api(boite, 'post', '/messages', { body: { fromAddress: boite.email, toAddress: emailDe(c), subject: m.sujet, content: m.html,
        mailFormat: 'html', isSchedule: true, scheduleType: 6, timeZone: TZ, scheduleTime: horaireZoho(new Date(c.envoyeLe)) } });
      for (const a of anciens) await zoho.api(boite, 'delete', `/folders/${outbox}/messages/${a.messageId}`);
      await Contact.updateOne({ _id: c._id }, { modele: m.modele, $unset: { relanceLe: 1 },
        notes: ajouterNote(c, `premier mail remplacé par le modèle « ${m.modele} », même horaire`) });
      faits.push(new Date(c.envoyeLe));
    } catch (e) { sautes.push(`${c.nom} (${erreurZoho(e)})`) }
  }
  if (!faits.length) throw visible(`Aucun mail remplacé. ${sautes.join(', ')}.`);
  const reste = aFaire.length - lot.length;
  return `${pluriel(faits.length, 'mail remplacé')}${plage(faits)}.${reste ? ` Il en reste ${reste} : relance l'ordre dans une heure (limite Zoho).` : ''}${sautes.length ? ` Sautés : ${sautes.join(', ')}.` : ''}`;
}

/* --- Écho : relance J+5, en réponse au premier mail --- */
async function envoyes(boite) {
  const { sent } = await zoho.dossiers(boite), tous = [];
  for (let start = 1; start <= 801; start += 200) {
    const page = await zoho.api(boite, 'get', '/messages/view', { params: { folderId: sent, start, limit: 200 } }) || [];
    tous.push(...page);
    if (page.length < 200) break;
  }
  return tous.map(m => ({ ...m, a: String(m.toAddress || '').replace(/&lt;|&gt;/g, ' ').toLowerCase() }));
}
async function relancer(ordre, boite, avancer) {
  const contacts = await Contact.find({ _id: { $in: ordre.cibles.map(c => c.contactId) }, espace: ordre.espace }).lean();
  const sautes = [], faits = [];
  const cibles = contacts.filter(c => {
    if (c.statut !== 'Envoyé' || c.relanceEnvoyeeLe) { sautes.push(`${c.nom} (${c.relanceEnvoyeeLe ? 'déjà relancé' : c.statut.toLowerCase()})`); return false }
    if (modeles.sansRelance(c)) { sautes.push(`${c.nom} (le mail promettait de ne pas relancer)`); return false }
    if (!emailDe(c)) { sautes.push(`${c.nom} (pas d'email)`); return false }
    return true;
  });
  const liste = cibles.length ? await envoyes(boite) : [];
  const slots = await creneaux(ordre.espace, cibles.length, FENETRES.relance[ordre.espace]);
  for (const [i, c] of cibles.entries()) {
    await avancer(i, cibles.length, 2, `Relance ${c.nom}`);
    const original = premierMail(liste, c);
    if (!original) { sautes.push(`${c.nom} (premier mail introuvable dans Envoyés)`); continue }
    const quand = slots[faits.length];
    try { await programmerRelance(boite, ordre.espace, c, original, quand) } catch (e) { sautes.push(`${c.nom} (${erreurZoho(e)})`); continue }
    faits.push(quand);
  }
  if (!faits.length && sautes.length) throw visible(`Aucune relance programmée. ${sautes.join(', ')}.`);
  return `${pluriel(faits.length, 'relance programmée')}${plage(faits)}.${sautes.length ? ` Sautés : ${sautes.join(', ')}.` : ''}`;
}

const premierMail = (liste, c) => liste.find(m => m.a.includes(emailDe(c)) && !/^re\s*:/i.test(m.subject || ''));
const plage = dates => dates.length === 1 ? ` pour le ${jourFr(dates[0])} à ${heureFr(dates[0])}`
  : dates.length ? `, du ${jourFr(dates[0])} ${heureFr(dates[0])} au ${jourFr(dates.at(-1))} ${heureFr(dates.at(-1))}` : '';
// Relance en réponse au premier mail (même fil), programmée à l'heure donnée.
async function programmerRelance(boite, espace, c, original, quand) {
  await zoho.api(boite, 'post', `/messages/${original.messageId}`, { body: { fromAddress: boite.email, toAddress: emailDe(c), action: 'reply',
    subject: `Re: ${original.subject}`, content: modeles.relance(espace, c), mailFormat: 'html',
    isSchedule: true, scheduleType: 6, timeZone: TZ, scheduleTime: horaireZoho(quand) } });
  await Contact.updateOne({ _id: c._id }, { statut: 'Relancé', relanceEnvoyeeLe: quand,
    notes: ajouterNote(c, `relance programmée le ${jourFr(quand)} à ${heureFr(quand)}`) });
}

/* --- Écho : réétaler les relances déjà programmées (une toutes les 20 min dans la fenêtre) --- */
async function replanifier(ordre, boite, avancer) {
  const { outbox } = await zoho.dossiers(boite);
  const enAttente = (await zoho.api(boite, 'get', '/messages/view', { params: { folderId: outbox, limit: 200 } }) || [])
    .filter(m => /^re\s*:/i.test(m.subject || '')).map(m => ({ ...m, a: adresse(String(m.toAddress || '').replace(/&lt;|&gt;/g, ' ')) }));
  const contacts = await Contact.find({ espace: ordre.espace, statut: 'Relancé', contact: /@/ }).lean();
  const parEmail = new Map(contacts.map(c => [emailDe(c), c]));
  const aDeplacer = enAttente.filter(m => parEmail.has(m.a));
  if (!aDeplacer.length) throw visible("Aucune relance programmée à réétaler dans la boîte d'envoi.");
  const liste = await envoyes(boite);
  const slots = await creneaux(ordre.espace, aDeplacer.length, FENETRES.relance[ordre.espace], aDeplacer.map(m => parEmail.get(m.a)._id));
  const faits = [], sautes = [];
  for (const [i, m] of aDeplacer.entries()) {
    const c = parEmail.get(m.a);
    await avancer(i, aDeplacer.length, 3, `Replanifie ${c.nom}`);
    const original = premierMail(liste, c);
    if (!original) { sautes.push(`${c.nom} (premier mail introuvable)`); continue }
    try {
      // On reprogramme d'abord, puis on retire l'ancienne : au pire un doublon visible, jamais une relance perdue.
      const quand = slots[faits.length];
      await programmerRelance(boite, ordre.espace, c, original, quand);
      await zoho.api(boite, 'delete', `/folders/${outbox}/messages/${m.messageId}`);
      faits.push(quand);
    } catch (e) { sautes.push(`${c.nom} (${erreurZoho(e)})`) }
  }
  if (!faits.length) throw visible(`Aucune relance réétalée. ${sautes.join(', ')}.`);
  return `${pluriel(faits.length, 'relance réétalée')}, une toutes les 20 min${plage(faits)}.${sautes.length ? ` Non déplacées : ${sautes.join(', ')}.` : ''}`;
}

/* --- Allô : relève de la boîte, réponses et adresses en échec --- */
const DEJA_CLASSE = ['Répondu', 'Démo prévue', 'Inscrit', 'Pas intéressé', 'Non', 'Injoignable'];
const ATTEND_REPONSE = ['Programmé', 'Envoyé', 'Relancé'];
// Allô relit les 14 derniers jours et mémorise les mails traités : rien n'est raté (même arrivé avant la
// connexion de la boîte), rien n'est traité deux fois.
const FENETRE = 14 * 864e5;
const AUTOMATIQUE = /réponse automatique|message automatique|automatic reply|auto.?reply|out of office|absence|accusé de réception|bien été (prise en compte|reçu)|ne pas répondre|noreply|no-reply/i;
const REBOND = /undeliver|non distribu|delivery status|échec de (la )?remise|returned to sender/i;
const GENERIQUES = /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|icloud|me|orange|wanadoo|free|sfr|laposte|aol|gmx|protonmail|proton)\./;
const adresse = v => (String(v || '').match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/) || [''])[0].toLowerCase();
const morceaux = email => { const [local, domaine = ''] = email.split('@'); return { local, domaine, nom: domaine.split('.')[0] } };

async function relever(espace, boite) {
  const { inbox } = await zoho.dossiers(boite);
  const traites = new Set(boite.traites || []);
  const messages = await zoho.api(boite, 'get', '/messages/view', { params: { folderId: inbox, limit: 200 } }) || [];
  const nouveaux = messages.filter(m => +m.receivedTime > Date.now() - FENETRE && !traites.has(String(m.messageId)))
    .sort((a, b) => a.receivedTime - b.receivedTime);
  const contacts = await Contact.find({ espace, contact: /@/ }).lean();
  const parEmail = new Map(contacts.map(c => [c.contact.trim().toLowerCase(), c]));

  // Un coach peut répondre d'une autre adresse que celle du fichier : on le retrouve par le fil de
  // discussion (sa réponse suit notre mail), puis par le nom de domaine (reding-running@outlook.fr ↔ contact@reding-running.fr).
  let fils = null;
  const retrouver = async m => {
    const de = adresse(m.fromAddress);
    if (parEmail.has(de)) return parEmail.get(de);
    fils ||= new Map((await envoyes(boite)).filter(e => e.threadId).map(e => [String(e.threadId), adresse(e.a)]));
    const parFil = m.threadId && parEmail.get(fils.get(String(m.threadId)));
    if (parFil) return parFil;
    const d = morceaux(de);
    return contacts.find(c => {
      const k = morceaux(c.contact.trim().toLowerCase());
      if (GENERIQUES.test(k.domaine)) return false;
      return (!GENERIQUES.test(d.domaine) && d.domaine === k.domaine) || (k.nom.length > 4 && d.local.replace(/[^a-z0-9]/g, '') === k.nom.replace(/[^a-z0-9]/g, ''));
    }) || null;
  };

  const reponses = [], rebonds = [], automatiques = [];
  for (const m of nouveaux) {
    traites.add(String(m.messageId));
    const de = adresse(m.fromAddress), sujet = String(m.subject || '');
    const resume = String(m.summary || sujet).replace(/\s+/g, ' ').trim();
    if (/mailer-daemon|postmaster/.test(de) || REBOND.test(sujet)) {
      const cible = [...parEmail.keys()].find(e => resume.toLowerCase().includes(e));
      const c = cible && parEmail.get(cible);
      if (c && c.statut !== 'Injoignable') {
        await Contact.updateOne({ _id: c._id }, { statut: 'Injoignable', notes: ajouterNote(c, 'mail revenu : adresse inexistante') });
        await journal(espace, 'allo', `Mail revenu pour ${c.nom} : adresse inexistante`);
        rebonds.push(c.nom);
      }
      continue;
    }
    const c = await retrouver(m);
    if (!c || DEJA_CLASSE.includes(c.statut)) continue;
    if (AUTOMATIQUE.test(sujet) || AUTOMATIQUE.test(de)) {
      // Une réponse automatique ne compte pas comme une réponse : on la note, le statut ne bouge pas.
      if (!String(c.notes || '').includes('réponse automatique')) await Contact.updateOne({ _id: c._id }, { notes: ajouterNote(c, 'réponse automatique reçue') });
      automatiques.push(c.nom);
      continue;
    }
    if (!ATTEND_REPONSE.includes(c.statut) && c.statut !== 'À envoyer') continue;
    const autreAdresse = de !== c.contact.trim().toLowerCase() ? ` (depuis ${de})` : '';
    await Contact.updateOne({ _id: c._id }, { statut: 'Répondu', reponseLe: new Date(+m.receivedTime),
      notes: ajouterNote(c, `réponse reçue${autreAdresse} : « ${resume.slice(0, 160)} »`) });
    await journal(espace, 'allo', `${c.nom} a répondu`);
    reponses.push(c.nom);
  }
  await Boite.updateOne({ espace }, { dernierReleve: new Date(), traites: [...traites].slice(-1000) });
  return { reponses, rebonds, automatiques, lus: nouveaux.length };
}
const resumeReleve = r => [
  r.reponses.length ? `${pluriel(r.reponses.length, 'réponse')} : ${r.reponses.join(', ')}` : 'Aucune nouvelle réponse',
  r.rebonds.length ? `${pluriel(r.rebonds.length, 'adresse')} en échec : ${r.rebonds.join(', ')}` : '',
  r.automatiques.length ? `${pluriel(r.automatiques.length, 'réponse automatique')} ignorée${r.automatiques.length > 1 ? 's' : ''} : ${r.automatiques.join(', ')}` : ''
].filter(Boolean).join('. ') + '.';

function erreurZoho(e) {
  const d = e.response?.data;
  return d?.data?.moreInfo || d?.data?.errorCode || d?.status?.description || e.message;
}

/* --- Un ordre --- */
async function executer(ordre) {
  const { espace, agent } = ordre;
  const avancer = (i, n, etape, tache) => etat(espace, agent, { etat: 'au_travail', tache: tache || ordre.label, progression: `${i}/${n}`, etape });
  try {
    await etat(espace, agent, { etat: 'au_travail', tache: ordre.label, progression: `0/${ordre.cibles.length || 1}`, etape: 1 });
    let compteRendu;
    if (ordre.action === 'consigne' && agent !== 'radar') {
      throw visible(`${NOMS[agent]} ne sait pas encore suivre une consigne libre : utilise un de ses boutons d'action.`);
    } else if (['radar', 'messager', 'scribe'].includes(agent) || ordre.action === 'preparer_appel') {
      if (!ia.configure()) throw visible("L'API Claude n'est pas configurée sur le serveur (ANTHROPIC_API_KEY).");
      compteRendu = agent === 'radar' ? await ia.radar(ordre, avancer)
        : agent === 'messager' ? await ia.messages(ordre, avancer)
        : agent === 'scribe' ? await ia.scribe(ordre, avancer)
        : await ia.ficheAppel(ordre, avancer);
    } else {
      const boite = await Boite.findOne({ espace }).lean();
      if (!boite) throw visible(`La boîte ${ESPACES[espace].email} n'est pas connectée : ouvre la fiche de ${NOMS[agent]} et clique sur « Connecter la boîte Zoho ».`);
      compteRendu = agent === 'facteur' ? await (ordre.action === 'reprogrammer' ? reprogrammer : programmer)(ordre, boite, avancer)
        : agent === 'echo' ? await (ordre.action === 'replanifier' ? replanifier : relancer)(ordre, boite, avancer)
        : resumeReleve(await relever(espace, boite));
    }
    await Ordre.updateOne({ _id: ordre._id }, { statut: 'fait', compteRendu, majLe: new Date() });
    await journal(espace, agent, compteRendu);
  } catch (e) {
    const message = e.visible ? e.message : e.response ? `Zoho a répondu : ${erreurZoho(e)}` : `Erreur : ${e.message}`;
    console.error(`Ordre ${ordre._id} (${agent}) :`, message);
    await Ordre.updateOne({ _id: ordre._id }, { statut: 'erreur', compteRendu: message, majLe: new Date() });
    await journal(espace, agent, `Bloqué : ${message}`);
  } finally {
    await etat(espace, agent, { etat: 'pause', tache: '', progression: '', etape: 0 });
  }
}

/* --- La recherche du lundi : 30 coachs par bureau (BUREAU_RECHERCHE_LUNDI), chaque lundi vers 6 h --- */
const RECHERCHE_LUNDI = Number(process.env.BUREAU_RECHERCHE_LUNDI) || 30;
async function rechercheDuLundi() {
  const p = heureParis(new Date());
  if (p.wd !== 'Mon' || p.h < 6 || !ia.configure()) return;
  const { annee, numero } = ia.semaineIso(), semaine = `${annee}-S${numero}`;
  for (const espace of Object.keys(ESPACES)) {
    const r = await Ronde.findOneAndUpdate({ espace, rechercheSemaine: { $ne: semaine } }, { rechercheSemaine: semaine }, { upsert: false });
    if (!r) continue;
    await Ordre.create({ espace, agent: 'radar', action: 'chercher', label: 'Recherche du lundi', auteur: 'Chef de bureau',
      consigne: `Recherche hebdomadaire : ${RECHERCHE_LUNDI} nouveaux coachs dans les zones du bureau.` });
  }
}

/* --- La file IA (Claude) --- */
let iaEnCours = false;
async function rondeIA() {
  if (iaEnCours) return;
  iaEnCours = true;
  try {
    let ordre;
    while ((ordre = await Ordre.findOneAndUpdate({ statut: 'en_attente', $or: [...EXECUTES_IA, SANS_EXECUTANT] }, { statut: 'en_cours', majLe: new Date() },
      { sort: { creeLe: 1 }, new: true }))) await executer(ordre);
  } catch (e) {
    console.error('Chef de bureau (IA) :', e.message);
  } finally { iaEnCours = false }
}

/* --- La ronde --- */
let enCours = false, encore = false;
const derniereReleve = {};
async function ronde() {
  if (enCours) { encore = true; return }
  enCours = true;
  try {
    await rechercheDuLundi();
    rondeIA();
    // Les mails programmés dont l'heure est passée sont partis.
    await Contact.updateMany({ statut: 'Programmé', envoyeLe: { $lt: new Date(Date.now() - 5 * MIN) } }, { statut: 'Envoyé' });
    for (const espace of Object.keys(ESPACES)) {
      const boite = await Boite.findOne({ espace }).lean();
      if (!boite || Date.now() - (derniereReleve[espace] || 0) < RELEVE) continue;
      derniereReleve[espace] = Date.now();
      try { await relever(espace, boite) } catch (e) { console.error(`Relève ${espace} :`, erreurZoho(e)) }
    }
    let ordre;
    while ((ordre = await Ordre.findOneAndUpdate({ statut: 'en_attente', $or: EXECUTES }, { statut: 'en_cours', majLe: new Date() },
      { sort: { creeLe: 1 }, new: true }))) await executer(ordre);
    await Promise.all(Object.keys(ESPACES).map(espace => Ronde.updateOne({ espace }, { derniereRonde: new Date() }, { upsert: true })));
  } catch (e) {
    console.error('Chef de bureau :', e.message);
  } finally {
    enCours = false;
    if (encore) { encore = false; setImmediate(ronde) }
  }
}

function demarrer() {
  if (!zoho.configure()) process.stdout.write('Chef de bureau : ZOHO_CLIENT_ID absent, les agents mail restent en pause.\n');
  if (!ia.configure()) process.stdout.write('Chef de bureau : ANTHROPIC_API_KEY absent, Radar, Messager, Scribe et les fiches d\'appel restent en pause.\n');
  // Au démarrage, aucun ordre ne peut être en cours : ceux qui l'étaient ont été coupés par un redémarrage
  // (un déploiement Render, par exemple). On les clôt sans les relancer, pour ne jamais programmer un mail
  // en double ni payer deux fois une recherche ; ce qui avait été fait reste dans le fichier.
  Ordre.updateMany({ statut: 'en_cours' }, { statut: 'erreur', majLe: new Date(),
    compteRendu: "Interrompu par un redémarrage du serveur. Ce qui avait déjà été fait est conservé ; relance l'ordre s'il reste du travail." }).catch(() => {});
  AgentEtat.updateMany({ etat: 'au_travail' }, { etat: 'pause', tache: '', progression: '', etape: 0, majLe: new Date() }).catch(() => {});
  setInterval(ronde, 20000);
  ronde();
  process.stdout.write('Chef de bureau : en service.\n');
}
// Appelé quand un ordre arrive : il part tout de suite, sans attendre la prochaine ronde.
const reveiller = () => setImmediate(ronde);

module.exports = { demarrer, reveiller, relever, creneaux, heureParis };
