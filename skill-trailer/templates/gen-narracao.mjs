// Narração de trailer (voz masculina grave) por cima da trilha,
// com ducking (música abaixa sob a voz) e re-mux no vídeo SEM re-render.
// Uso: node gen-narracao.mjs
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const VO = join(ROOT, 'assets', 'vo');
mkdirSync(VO, { recursive: true });

// Voz: vazio = INEMA_VOZ_MOTOR/MODELO do painel (Nei, 22/12/2026). Para fixar uma voz neste filme, 'motor:voz':
// 'edge:it-IT-GiuseppeMultilingualNeural' = Giuseppe (it-IT multilíngue, masc., calor "latino" no PT — combina com épico/fábula).
// Alternativa p/ DOCUMENTÁRIO (mais clara/nativa): 'edge:pt-BR-AntonioNeural' com rate -6% pitch -10Hz.
// (edge-tts PT-BR só tem 1 masc. nativo, o Antonio; as multilíngues dão mais opções de timbre.)
const VOZ = '';
const SOM = process.env.INEMA_SOM_CMD || `${homedir()}/projetos/wifi/scripts/inema-som`;
const RATE = '-10%';   // mais lento = gravidade de trailer (RATE e PITCH só valem no edge)
const PITCH = '-22Hz'; // mais grave

// falas posicionadas nos vãos (fora das legendas de diálogo), arco de trailer
const LINES = [
  { id: 'vo1', t: 3.0,   text: 'Num mundo onde a própria vida brilha.' },
  { id: 'vo2', t: 13.0,  text: 'Onde cada criatura é sagrada.' },
  { id: 'vo3', t: 40.0,  text: 'Um equilíbrio antigo está prestes a se romper.' },
  { id: 'vo4', t: 59.0,  text: 'Das profundezas, o fogo desperta para consumir tudo.' },
  { id: 'vo5', t: 82.0,  text: 'E quando não restar mais para onde fugir...' },
  { id: 'vo6', t: 112.0, text: 'só a coragem dirá quem sobrevive às cinzas.' },
];

// 1) gerar cada fala (cache: não regera se já existe)
const probeDur = (f) => parseFloat(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout) || 0;
for (const l of LINES) {
  const out = join(VO, `${l.id}.mp3`);
  if (existsSync(out)) { l.dur = probeDur(out); console.log(`-> ${l.id} (cache, ${l.dur.toFixed(1)}s)`); continue; }
  process.stdout.write(`-> ${l.id} @${l.t}s ... `);
  const r = spawnSync(SOM, ['voz', '-o', out, ...(VOZ ? ['--voz', VOZ] : []), `--rate=${RATE}`, `--pitch=${PITCH}`], { input: l.text, encoding: 'utf8' });
  if (r.status !== 0) { console.error('FALHOU a voz:', r.stderr || r.stdout); process.exit(1); }
  l.dur = probeDur(out);
  console.log(`ok (${l.dur.toFixed(1)}s)`);
}

// 2) mix (ducking) + re-mux no vídeo
const VIDEO = join(ROOT, 'avatar-fogo-cinzas-full.mp4');
const TRILHA = join(ROOT, 'trilha.wav');
const OUT = join(ROOT, 'avatar-fogo-cinzas-full-narrado.mp4');
if (!existsSync(VIDEO) || !existsSync(TRILHA)) { console.error('vídeo ou trilha ausente'); process.exit(1); }

// inputs: 0=vídeo, 1=trilha, 2..=falas
const inputs = ['-i', VIDEO, '-i', TRILHA];
LINES.forEach((l) => { inputs.push('-i', join(VO, `${l.id}.mp3`)); });

const fc = [];
// bus de voz: cada fala normalizada (alta) e atrasada
LINES.forEach((l, i) => {
  const ms = Math.round(l.t * 1000);
  fc.push(`[${2 + i}:a]loudnorm=I=-14:TP=-1.5,adelay=${ms}|${ms}[v${i}]`);
});
fc.push(`${LINES.map((_, i) => `[v${i}]`).join('')}amix=inputs=${LINES.length}:normalize=0,volume=1.6,aformat=sample_fmts=fltp:channel_layouts=stereo[vobus]`);
// ducking DETERMINÍSTICO: música cai p/ ~0.32 nas janelas de narração
const W = LINES.map((l) => `between(t,${(l.t - 0.15).toFixed(2)},${(l.t + l.dur + 0.35).toFixed(2)})`).join('+');
fc.push(`[1:a]volume=eval=frame:volume='1-0.68*min(1,(${W}))'[ducked]`);
// mix final
fc.push(`[ducked][vobus]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.97,loudnorm=I=-15:TP=-1.2,aformat=sample_fmts=s16:channel_layouts=stereo[outa]`);

// duração do vídeo p/ fixar o corte (sem -shortest)
const vd = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', VIDEO], { encoding: 'utf8' });
const VDUR = (parseFloat(vd.stdout) || 135.7).toFixed(3);
const args = ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', fc.join(';'),
  '-map', '0:v', '-c:v', 'copy', '-map', '[outa]', '-c:a', 'aac', '-b:a', '192k', '-t', VDUR, OUT];
console.log('\nmixando + re-mux (sem re-render)...');
const r = spawnSync('ffmpeg', args, { stdio: 'inherit' });
if (r.status !== 0) { console.error('ffmpeg falhou'); process.exit(1); }

const p = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', OUT], { encoding: 'utf8' });
console.log('\n✓ narrado:', parseFloat(p.stdout).toFixed(1) + 's ->', OUT);
