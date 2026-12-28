import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campaignTemplate } from '../src/campaign.js';
import { draftMessages } from '../src/reelDelivery.js';

test('resuelve enlaces y nombre sin interferir con el nombre de usuario del mensaje', () => {
  const campaign = { name: 'Tema', caption: 'Nuevo {lanzamiento}', links: ['https://example.org/d'], keywords: 'demo', message: 'Hola {username} {enlace}', reply: 'Enviado' };
  const template = campaignTemplate(campaign);
  campaign.links[0] = 'https://example.org/nuevo';
  assert.equal(template.caption, 'Nuevo Tema');
  assert.equal(template.prefs.keywords, 'demo');
  assert.deepEqual(draftMessages(template.prefs), { mode: 'dm', templates: ['Hola {username} https://example.org/d'], publicReplies: ['Enviado'], button: null });
});

test('admite respuesta pública sin mensaje privado y campañas sin automatización', () => {
  assert.equal(campaignTemplate({ name: 'Tema' }).prefs, null);
  const { prefs } = campaignTemplate({ name: 'Tema', reply: 'Gracias' });
  assert.deepEqual(draftMessages(prefs), { mode: 'reply', templates: [], publicReplies: ['Gracias'], button: null });
});
