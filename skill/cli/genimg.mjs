// Gera imagem por quem estiver escolhido no painel: INEMA_IMAGEM_MOTOR e INEMA_IMAGEM_RESERVA do modelos.env, pelo inema-imagem
// (Nei, 22/12/2026). `model` explícito (ex.: flux2-klein) = escolha daquele pedido: vai direto ao inemaimg local, só com OK do Nei.
// Máquina sem o inema-imagem: inemaimg, como antes.
// Uso: node cli/genimg.mjs <saida.png> "<prompt>" [model] [WxH] [seed]
import { existsSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

const URL = process.env.INEMAIMG_URL || 'http://localhost:8000';
const CENTRAL = process.env.INEMA_IMAGEM_CMD || `${homedir()}/projetos/wifi/scripts/inema-imagem`;

export async function generateImage(outPath, prompt, { model, width = 1280, height = 720, steps = 4, seed } = {}) {
  if (!model && existsSync(CENTRAL)) {
    const args = ['--criar', '--pronto', '-o', resolve(outPath), '--tamanho', `${width}x${height}`];
    if (seed != null) args.push('--seed', String(seed));
    const r = spawnSync(CENTRAL, args, { input: prompt, encoding: 'utf8',
      env: { ...process.env, INEMA_USO: process.env.INEMA_USO || 'pixflow' } }  /* escolha por skill: INEMA_IMAGEM_MOTOR__<SKILL> */);
    if (r.status !== 0) throw new Error((r.stderr || String(r.error || 'inema-imagem falhou')).trim().slice(-400));
    return outPath;
  }
  model = model || 'flux2-klein';
  const body = { model, prompt, width, height, steps };
  if (seed != null) body.seed = seed;
  const res = await fetch(`${URL}/generate`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`inemaimg ${res.status}: ${await res.text()}`);
  const j = await res.json();
  if (!j.image) throw new Error('resposta sem campo image');
  writeFileSync(outPath, Buffer.from(j.image, 'base64'));
  return outPath;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , out, prompt, model, size, seed] = process.argv;
  if (!out || !prompt) { console.error('uso: node cli/genimg.mjs <saida.png> "<prompt>" [model] [WxH] [seed]'); process.exit(1); }
  const [w, h] = (size || '1280x720').toLowerCase().split('x').map(Number);
  generateImage(out, prompt, { model: model || undefined, width: w, height: h, seed: seed ? Number(seed) : undefined })
    .then((p) => { console.log('img ->', p); process.exit(0); })
    .catch((e) => { console.error('erro genimg:', e.message); process.exit(1); });
}
