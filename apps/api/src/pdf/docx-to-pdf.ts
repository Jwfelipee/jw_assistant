import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const TIMEOUT_MS = 90_000;
const SOFFICE_BIN = process.env.SOFFICE_BIN ?? 'soffice';

/** O LibreOffice é pesado: uma conversão por vez (fila simples). */
let queue: Promise<unknown> = Promise.resolve();

function run(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(SOFFICE_BIN, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const err: Buffer[] = [];
    child.stderr.on('data', (c: Buffer) => err.push(c));
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('LibreOffice demorou demais para converter o S-140.'));
    }, TIMEOUT_MS);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(
        new Error(
          `Não foi possível executar o LibreOffice (${SOFFICE_BIN}): ${e.message}`,
        ),
      );
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else
        reject(
          new Error(
            `LibreOffice falhou (código ${code}): ${Buffer.concat(err).toString()}`,
          ),
        );
    });
  });
}

async function convert(docx: Buffer): Promise<Buffer> {
  // Arquivos e perfil vivem numa pasta temporária apagada ao final.
  const dir = await mkdtemp(join(tmpdir(), 's140-'));
  try {
    const input = join(dir, 'S-140.docx');
    await writeFile(input, docx);
    await run([
      `-env:UserInstallation=${pathToFileURL(join(dir, 'profile')).href}`,
      '--headless',
      '--norestore',
      '--convert-to',
      'pdf',
      '--outdir',
      dir,
      input,
    ]);
    return await readFile(join(dir, 'S-140.pdf'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Converte um .docx em PDF com o LibreOffice headless. */
export function docxToPdf(docx: Buffer): Promise<Buffer> {
  const job = queue.then(() => convert(docx));
  queue = job.catch(() => undefined);
  return job;
}
