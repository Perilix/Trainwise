const nodemailer = require('nodemailer');

// Un serveur SMTP du domaine (SMTP_HOST…) quand il est configuré, sinon le Gmail historique.
const transporter = nodemailer.createTransport(
  process.env.SMTP_HOST
    ? {
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 465,
        secure: (Number(process.env.SMTP_PORT) || 465) === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
      }
    : { service: 'gmail', auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD } }
);

/** L'adresse qui envoie les mails, et à laquelle les coachs répondent. */
const senderAddress = () => process.env.MAIL_FROM || process.env.SMTP_USER || process.env.EMAIL_USER;
exports.senderAddress = senderAddress;

/** Envoie un mail depuis l'adresse de l'application. */
exports.send = (options) => transporter.sendMail({ from: `"Trainwise" <${senderAddress()}>`, ...options });

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

// ---- Mails envoyés aux inscrits : même habillage que l'app (fond beige, logo,
// carte navy de mise en avant). Mise en page en tableaux et styles en ligne,
// seuls compris de toutes les messageries. Le logo et le filigrane sont servis
// par le site ; sans eux le mail reste lisible.
const FONT = "font-family:'Poppins','Helvetica Neue',Helvetica,Arial,sans-serif;";
const siteUrl = () => (process.env.FRONTEND_URL || 'https://www.trainwise-app.com').replace(/\/$/, '');

const brandMail = ({ title, greeting, intro, card, note }) => `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light only">
  <title>${escapeHtml(title)}</title>
  <style>@import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700&display=swap');</style>
</head>
<body style="margin:0;padding:0;background-color:#F6F4F0;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F6F4F0;">
    <tr>
      <td align="center" style="padding:36px 24px 32px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
          <tr>
            <td style="padding:0 0 26px;">
              <img src="${siteUrl()}/brand/mail-logo.png" width="88" alt="Trainwise" style="display:block;border:0;width:88px;height:auto;${FONT}font-size:22px;font-weight:700;color:#003554;">
            </td>
          </tr>
          <tr>
            <td style="${FONT}font-size:15px;line-height:24px;font-weight:600;color:#051923;padding:0 0 6px;">${greeting}</td>
          </tr>
          <tr>
            <td style="${FONT}font-size:15px;line-height:24px;color:#5A6878;padding:0 0 20px;">${intro}</td>
          </tr>
          <tr>
            <td bgcolor="#003554" style="background-color:#003554;background-image:url('${siteUrl()}/brand/mail-glyph.png');background-repeat:no-repeat;background-position:right -18px bottom -34px;border-radius:24px;padding:28px 28px 30px;">
              ${card}
            </td>
          </tr>
          <tr>
            <td style="${FONT}font-size:13px;line-height:21px;color:#7D8793;padding:20px 0 26px;">${note}</td>
          </tr>
          <tr>
            <td style="border-top:1px solid #E7E2D9;${FONT}font-size:12px;line-height:18px;color:#7D8793;padding:18px 0 0;">
              Trainwise · <a href="${siteUrl()}" style="color:#7D8793;text-decoration:none;">www.trainwise-app.com</a><br>
              Une question ? Écris-nous à <a href="mailto:${senderAddress()}" style="color:#7D8793;text-decoration:none;">${senderAddress()}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

const cardOverline = (text) =>
  `<div style="${FONT}font-size:11px;line-height:14px;letter-spacing:.66px;font-weight:700;color:#7FD3FD;text-transform:uppercase;padding:0 0 12px;">${text}</div>`;

/** Durée de validité du lien de réinitialisation et du code de confirmation. */
const VALIDITY_MINUTES = 10;
exports.VALIDITY_MINUTES = VALIDITY_MINUTES;

exports.sendPasswordResetEmail = async (email, resetUrl) => {
  const url = escapeHtml(resetUrl);
  await transporter.sendMail({
    from: `"Trainwise" <${senderAddress()}>`,
    to: email,
    subject: 'Choisis un nouveau mot de passe Trainwise',
    text: `Bonjour,\n\nTu as demandé à changer ton mot de passe Trainwise. Ouvre ce lien pour en choisir un nouveau (valable ${VALIDITY_MINUTES} minutes) :\n${resetUrl}\n\nSi tu n'es pas à l'origine de cette demande, ignore ce message : ton mot de passe ne change pas.`,
    html: brandMail({
      title: 'Choisis un nouveau mot de passe',
      greeting: 'Bonjour,',
      intro: 'Tu as demandé à changer ton mot de passe.',
      card: `${cardOverline('Mot de passe')}
              <div style="${FONT}font-size:22px;line-height:29px;font-weight:700;color:#FFFFFF;padding:0 0 6px;">Choisis-en un nouveau</div>
              <div style="${FONT}font-size:14px;line-height:21px;color:#B3C2CC;padding:0 0 20px;">Le lien est valable ${VALIDITY_MINUTES} minutes.</div>
              <a href="${url}" style="display:inline-block;background-color:#00A6FB;color:#FFFFFF;${FONT}font-size:15px;line-height:20px;font-weight:600;text-decoration:none;border-radius:12px;padding:13px 22px;">Choisir un nouveau mot de passe</a>`,
      note: "Si tu n’es pas à l’origine de cette demande, ignore ce message : ton mot de passe ne change pas."
    })
  });
};

// Code à 6 chiffres qui confirme l'adresse à l'inscription.
exports.sendVerificationCodeEmail = async (email, code, firstName) => {
  const hello = firstName ? `Bonjour ${escapeHtml(firstName)},` : 'Bonjour,';
  await transporter.sendMail({
    from: `"Trainwise" <${senderAddress()}>`,
    to: email,
    subject: `${code} est ton code Trainwise`,
    text: `${firstName ? `Bonjour ${firstName},` : 'Bonjour,'}\n\nTon code de confirmation Trainwise : ${code}\n\nIl est valable ${VALIDITY_MINUTES} minutes. Tu n'as pas créé de compte Trainwise ? Ignore simplement ce message.`,
    html: brandMail({
      title: 'Ton code Trainwise',
      greeting: hello,
      intro: 'Plus qu’une étape : saisis ce code dans l’application pour confirmer ton adresse email.',
      card: `${cardOverline('Ton code')}
              <div style="${FONT}font-size:42px;line-height:48px;font-weight:700;letter-spacing:9px;color:#FFFFFF;padding:0 0 12px;">${code}</div>
              <div style="${FONT}font-size:14px;line-height:21px;color:#B3C2CC;">Valable ${VALIDITY_MINUTES} minutes</div>`,
      note: 'Tu n’as pas créé de compte Trainwise ? Ignore simplement ce message.'
    })
  });
};

// Prévient l'équipe qu'un inscrit a choisi « Coach » : le compte reste athlète
// tant qu'un admin ne l'a pas passé en coach depuis le back-office.
exports.sendCoachRequestEmail = async (user) => {
  const name = `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Sans nom';
  const date = new Date(user.coachRequestedAt || Date.now()).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' });

  await transporter.sendMail({
    from: `"Trainwise" <${senderAddress()}>`,
    to: process.env.COACH_REQUEST_EMAIL || 'julien@trainwise-app.com, hugo@trainwise-app.com',
    replyTo: user.email,
    subject: `Nouvelle demande coach : ${name}`,
    text: `${name} (${user.email}) vient de créer un compte en choisissant « Coach », le ${date}.\n\nLe compte est athlète pour l'instant : passe-le en coach dans le back-office (Utilisateurs > ${user.email} > Rôle).`,
    html: `
      <div style="font-family: 'Helvetica Neue', Arial, sans-serif; max-width: 560px; color: #374151; font-size: 15px; line-height: 1.6;">
        <h2 style="color: #051923; margin: 0 0 16px;">Nouvelle demande coach</h2>
        <p style="margin: 0 0 8px;"><strong>${escapeHtml(name)}</strong> vient de créer un compte en choisissant « Coach ».</p>
        <p style="margin: 0 0 8px;">Email : <a href="mailto:${escapeHtml(user.email)}">${escapeHtml(user.email)}</a></p>
        <p style="margin: 0 0 16px;">Date : ${escapeHtml(date)}</p>
        <p style="margin: 0; color: #6b7280; font-size: 13px;">Le compte est athlète pour l'instant : passe-le en coach dans le back-office (Utilisateurs &gt; fiche &gt; Rôle). Répondre à ce mail écrit directement à la personne.</p>
      </div>
    `
  });
};
