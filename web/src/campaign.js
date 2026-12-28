export function campaignTemplate(campaign) {
  const render = (text) => (text || '').replace(/\{(lanzamiento|enlace)\}/g, (_, key) =>
    key === 'lanzamiento' ? campaign.name : campaign.links[0] || '');
  const caption = render(campaign.caption);
  const message = render(campaign.message);
  const reply = render(campaign.reply);
  const prefs = {
    keywords: campaign.keywords, includeMedia: false, buttonOn: false,
    mode: message ? 'dm' : 'reply', publicOn: Boolean(message && reply),
    templates: [message], commentReplies: [reply], publicReplies: [reply],
  };
  return { caption, prefs: message || reply ? prefs : null };
}
