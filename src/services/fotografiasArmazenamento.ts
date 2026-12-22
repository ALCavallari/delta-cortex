import type { Fotografia } from '@/types';
import { bancoOperacional } from './supabaseOperacional';

export async function requisitarFotografias(url: string, init: RequestInit = {}, tokenFixo?: string) {
  const sessao = tokenFixo ? null : await bancoOperacional().auth.getSession();
  const token = tokenFixo ?? sessao?.data.session?.access_token;
  if (!token || sessao?.error) throw new Error('Entre novamente para acessar as fotografias.');
  const resposta = await fetch(url, { ...init, cache: 'no-store', credentials: 'same-origin',
    signal: init.signal ?? AbortSignal.timeout(120000),
    headers: { ...Object.fromEntries(new Headers(init.headers)), Authorization: `Bearer ${token}` },
  });
  if (!resposta.ok) {
    const erro = await resposta.json().catch(() => null);
    throw new Error(typeof erro?.erro === 'string' ? erro.erro : 'Não foi possível acessar as fotografias. Tente novamente.');
  }
  return resposta;
}
export async function baixarFotografia(id: string) {
  return (await requisitarFotografias(`/api/fotografias/${encodeURIComponent(id)}`)).blob();
}
interface EstadoFoto { uploadId: string; offset: number; concluido: boolean; path: string }
export async function enviarFotografiaDrive(foto: Fotografia, operacionalId: string, token?: string) {
  if (!/^data:image\/(jpeg|png|webp);base64,/i.test(foto.dataUrl)) throw new Error('Formato de fotografia inválido.');
  const blob = await (await fetch(foto.dataUrl)).blob();
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  const hash = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
  const resposta = await requisitarFotografias('/api/fotografias/envios', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      fotoId: foto.id, registroId: foto.registroCampoId, visitaId: foto.visitaId, operacionalId,
      tamanho: blob.size, tipo: blob.type, hash,
    }),
  }, token);
  let estado: EstadoFoto = await resposta.json();
  const bloco = 1024 * 1024;
  while (!estado.concluido) {
    if (!navigator.onLine) throw new Error('Envio pausado. A fotografia permanece salva no dispositivo para nova tentativa.');
    const anterior = estado.offset;
    const parte = blob.slice(anterior, Math.min(anterior + bloco, blob.size));
    estado = await (await requisitarFotografias(`/api/fotografias/envios/${encodeURIComponent(estado.uploadId)}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'X-Foto-Offset': String(anterior) }, body: parte,
    }, token)).json();
    if (!estado.concluido && estado.offset <= anterior) throw new Error('O envio não avançou. Tente sincronizar novamente.');
  }
  if (!estado.path || estado.offset !== blob.size) throw new Error('O servidor não confirmou a fotografia completa.');
  return { id: foto.id, registro_id: foto.registroCampoId, visita_id: foto.visitaId,
    nome_arquivo: `${foto.id}.${blob.type.split('/')[1]}`, storage_path: estado.path,
    tamanho_bytes: blob.size, tipo_mime: blob.type, capturada_em: foto.capturadaEm,
    utm_info: foto.utmInfo, cliente_projeto_info: foto.clienteProjetoInfo };
}
