import 'server-only';
import { createHash, createSign } from 'node:crypto';

export class ErroFotos extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export const TAMANHO_BLOCO = 1024 * 1024;
export const LIMITE_FOTO = 50 * 1024 * 1024;
export const TABELA_DRIVE = 'fotografias_drive_arquivos';
export const TIPOS_FOTO = ['image/jpeg', 'image/png', 'image/webp'];
const API = 'https://www.googleapis.com/drive/v3';
let tokenAtual: { valor: string; ate: number; email: string } | undefined;

export function configuracaoDrive() {
  try {
    const json = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? '');
    const pasta = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID?.trim();
    if (json.type !== 'service_account' || typeof json.client_email !== 'string' ||
      typeof json.private_key !== 'string' || !pasta || !/^[\w-]+$/.test(pasta)) throw new Error();
    return { email: json.client_email as string, chave: json.private_key as string, pasta };
  } catch {
    throw new ErroFotos('Configure GOOGLE_SERVICE_ACCOUNT_JSON e GOOGLE_DRIVE_ROOT_FOLDER_ID no servidor.', 503);
  }
}

async function tokenGoogle() {
  const config = configuracaoDrive();
  if (tokenAtual && tokenAtual.email === config.email && tokenAtual.ate > Date.now() + 60000) return tokenAtual.valor;
  const agora = Math.floor(Date.now() / 1000);
  const base64 = (valor: unknown) => Buffer.from(JSON.stringify(valor)).toString('base64url');
  const entrada = `${base64({ alg: 'RS256', typ: 'JWT' })}.${base64({
    // A conta de serviço só alcança o acervo que recebeu permissão no Drive;
    // não usa delegação de domínio nem representa as contas dos usuários.
    iss: config.email, scope: 'https://www.googleapis.com/auth/drive',
    aud: 'https://oauth2.googleapis.com/token', iat: agora, exp: agora + 3600,
  })}`;
  const assinatura = createSign('RSA-SHA256').update(entrada).sign(config.chave, 'base64url');
  const resposta = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(20000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${entrada}.${assinatura}` }),
  });
  if (!resposta.ok) throw new ErroFotos('Não foi possível autenticar a conta de serviço do Google Drive.', 503);
  const data = await resposta.json();
  if (typeof data.access_token !== 'string') throw new ErroFotos('Autenticação do Google Drive indisponível.', 503);
  tokenAtual = { valor: data.access_token, ate: Date.now() + Number(data.expires_in ?? 3600) * 1000, email: config.email };
  return tokenAtual.valor;
}

export async function solicitarDrive(url: string, init: RequestInit = {}) {
  // URLs de retomada são geradas pelo Google e persistidas somente pelo servidor.
  const destino = new URL(url);
  if (destino.origin !== 'https://www.googleapis.com' || !destino.pathname.startsWith('/')) throw new ErroFotos('Destino do Drive inválido.', 500);
  return fetch(destino, { ...init, cache: 'no-store', redirect: 'manual',
    signal: init.signal ?? AbortSignal.timeout(45000),
    headers: { ...Object.fromEntries(new Headers(init.headers)), Authorization: `Bearer ${await tokenGoogle()}` },
  });
}

export interface ArquivoDrive {
  id: string; name?: string; mimeType: string; size?: string; sha256Checksum?: string; driveId?: string;
  trashed?: boolean; parents?: string[]; capabilities?: { canAddChildren?: boolean };
}
export async function metadadosDrive(id: string): Promise<ArquivoDrive | null> {
  const resposta = await solicitarDrive(`${API}/files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id,name,mimeType,size,sha256Checksum,driveId,trashed,parents,capabilities(canAddChildren)`);
  if (resposta.status === 404) return null;
  if (!resposta.ok) throw new ErroFotos('Não foi possível consultar o arquivo privado no Drive.', 503);
  return resposta.json();
}
export async function conferirPastaDrive() {
  const config = configuracaoDrive();
  const pasta = await metadadosDrive(config.pasta);
  if (!pasta || pasta.trashed || pasta.mimeType !== 'application/vnd.google-apps.folder' || !pasta.driveId || !pasta.capabilities?.canAddChildren) {
    throw new ErroFotos('A conta de serviço precisa ter acesso de gravação à pasta em um Drive compartilhado.', 503);
  }
  return pasta;
}
export async function gerarIdDrive() {
  const resposta = await solicitarDrive(`${API}/files/generateIds?count=1&space=drive&type=files`);
  if (!resposta.ok) throw new ErroFotos('Não foi possível reservar um arquivo no Drive.', 503);
  const data = await resposta.json();
  if (!data.ids?.[0]) throw new ErroFotos('O Drive não confirmou o identificador do arquivo.', 503);
  return data.ids[0] as string;
}
export async function criarPastaDrive(id: string, nome: string, pai: string) {
  const resposta = await solicitarDrive(`${API}/files?supportsAllDrives=true`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, name: nome, mimeType: 'application/vnd.google-apps.folder', parents: [pai] }),
  });
  if (!resposta.ok && resposta.status !== 409) throw new ErroFotos('Não foi possível criar a pasta das fotografias.', 503);
  if (resposta.status === 409) {
    await renomearPastaDrive(id, nome, pai);
  }
}
export async function renomearPastaDrive(id: string, nome: string, pai: string) {
  const pasta = await metadadosDrive(id);
  if (!pasta || pasta.trashed || pasta.mimeType !== 'application/vnd.google-apps.folder' || !pasta.parents?.includes(pai)) throw new ErroFotos('Pasta do Drive inconsistente.', 503);
  if (pasta.name === nome) return;
  // Altera somente o nome: mantém ID, pais, arquivos e permissões existentes.
  const resposta = await solicitarDrive(`${API}/files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id,name`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nome }),
  });
  if (!resposta.ok) throw new ErroFotos('Não foi possível atualizar o nome da pasta no Drive.', 503);
}
export async function iniciarEnvioDrive(id: string, nome: string, pasta: string, tipo: string, tamanho: number) {
  const resposta = await solicitarDrive(`https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,size,sha256Checksum`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': tipo, 'X-Upload-Content-Length': String(tamanho) },
    body: JSON.stringify({ id, name: nome, mimeType: tipo, parents: [pasta] }),
  });
  const sessao = resposta.headers.get('location');
  if (!resposta.ok || !sessao || new URL(sessao).origin !== 'https://www.googleapis.com') throw new ErroFotos('O Drive não confirmou o início do envio.', 503);
  return sessao;
}
export async function baixarDrive(id: string) {
  const resposta = await solicitarDrive(`${API}/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
  if (!resposta.ok || !resposta.body) throw new ErroFotos('Não foi possível baixar a fotografia no Google Drive.', 503);
  return resposta;
}
export async function conferirArquivoDrive(id: string, tamanho: number, tipo: string, hash: string) {
  const arquivo = await metadadosDrive(id);
  if (!arquivo || arquivo.trashed || Number(arquivo.size) !== tamanho || arquivo.mimeType !== tipo) throw new ErroFotos('O Drive ainda não confirmou a fotografia completa.', 409);
  let checksum = arquivo.sha256Checksum;
  if (!checksum) {
    const resposta = await baixarDrive(id);
    const leitor = resposta.body!.getReader();
    const digest = createHash('sha256'); let total = 0;
    try {
      for (;;) {
        const { done, value } = await leitor.read(); if (done) break;
        total += value.byteLength;
        if (total > tamanho) throw new ErroFotos('Tamanho da fotografia inconsistente.', 409);
        digest.update(value);
      }
    } finally { await leitor.cancel().catch(() => {}); }
    if (total !== tamanho) throw new ErroFotos('A fotografia no Drive está incompleta.', 409);
    checksum = digest.digest('hex');
  }
  if (checksum.toLowerCase() !== hash.toLowerCase()) throw new ErroFotos('A verificação de integridade da fotografia falhou.', 409);
}

export function assinaturaImagem(bytes: Uint8Array, tipo: string) {
  if (tipo === 'image/jpeg') return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (tipo === 'image/png') return Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  return tipo === 'image/webp' && Buffer.from(bytes.subarray(0,4)).toString() === 'RIFF' && Buffer.from(bytes.subarray(8,12)).toString() === 'WEBP';
}
