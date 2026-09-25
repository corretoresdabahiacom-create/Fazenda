#!/usr/bin/env node
// Restaura no Firestore um backup baixado em Painel Admin → Backup.
//
// Uso (no computador, Node 18+):
//   node scripts/restaurar-backup.mjs backup-agro-gestao-AAAA-MM-DD.json chave-conta-servico.json
//   node scripts/restaurar-backup.mjs backup.json chave.json --sobrescrever
//
// Sem --sobrescrever: só CRIA o que não existe (documentos que já existem
// ficam como estão). Com --sobrescrever: grava por cima com o conteúdo do
// backup. Nada é apagado. A chave da conta de serviço é baixada no Console do
// Firebase → Configurações do projeto → Contas de serviço; NÃO a coloque no
// repositório.

import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';

const [arqBackup, arqChave, ...opcoes] = process.argv.slice(2);
if (!arqBackup || !arqChave) {
  console.error('Uso: node scripts/restaurar-backup.mjs <backup.json> <chave-conta-servico.json> [--sobrescrever]');
  process.exit(1);
}
const sobrescrever = opcoes.includes('--sobrescrever');
const backup = JSON.parse(readFileSync(arqBackup, 'utf8'));
const chave = JSON.parse(readFileSync(arqChave, 'utf8'));
if (backup.formato !== 'agro-gestao-backup-v1' || !Array.isArray(backup.documentos)) {
  console.error('Arquivo não é um backup do Agro Gestão (formato agro-gestao-backup-v1).');
  process.exit(1);
}

const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
async function token() {
  const agora = Math.floor(Date.now() / 1000);
  const corpo = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: chave.client_email, scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token', iat: agora, exp: agora + 3600,
  })}`;
  const assinatura = createSign('RSA-SHA256').update(corpo).sign(chave.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${corpo}.${assinatura}` }),
  });
  const j = await res.json();
  if (!j.access_token) throw new Error(`Não consegui o token do Google: ${JSON.stringify(j).slice(0, 200)}`);
  return j.access_token;
}

const base = backup.base; // projects/{p}/databases/{db}/documents
if (!String(base).startsWith(`projects/${chave.project_id}/`)) {
  console.error(`O backup é do projeto "${String(base).split('/')[1]}" e a chave é do projeto "${chave.project_id}". Abortado.`);
  process.exit(1);
}

const acesso = await token();
let criados = 0, jaExistiam = 0, falhas = 0;
for (let i = 0; i < backup.documentos.length; i += 400) {
  const lote = backup.documentos.slice(i, i + 400);
  const res = await fetch(`https://firestore.googleapis.com/v1/${base}:batchWrite`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${acesso}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writes: lote.map(d => ({ update: { name: d.name, fields: d.fields || {} }, ...(sobrescrever ? {} : { currentDocument: { exists: false } }) })),
    }),
  });
  const j = await res.json();
  if (!res.ok) { console.error('Falha no lote:', JSON.stringify(j).slice(0, 300)); process.exit(1); }
  (j.status || []).forEach((st, k) => {
    if (!st || !st.code) criados++;
    else if (st.code === 6) jaExistiam++; // ALREADY_EXISTS
    else { falhas++; console.error(`Falhou: ${lote[k].name} — ${st.message}`); }
  });
  console.log(`${Math.min(i + 400, backup.documentos.length)} de ${backup.documentos.length}...`);
}
console.log(`Pronto: ${criados} gravado(s), ${jaExistiam} já existia(m) (mantido(s)), ${falhas} falha(s).`);
