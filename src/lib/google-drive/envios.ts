import 'server-only';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { bancoFotosServidor } from './acesso';
import { dadosPastaProjeto, dadosPastaVisita } from './pastas';
import { ErroFotos, TABELA_DRIVE, TAMANHO_BLOCO, assinaturaImagem, conferirArquivoDrive,
  conferirPastaDrive, configuracaoDrive, criarPastaDrive, gerarIdDrive, iniciarEnvioDrive, metadadosDrive, solicitarDrive } from './drive';

export interface EnvioFotoDrive {
  storage_path: string; upload_id: string; fotografia_id: string; registro_id: string; visita_id: string;
  visita_operacional_id: string; projeto_id: string; autor_id: string | null; pasta_raiz: string;
  drive_file_id: string; sessao_url: string | null; tamanho_bytes: number; tipo_mime: string;
  sha256: string; confirmado_em: string | null; origem_supabase: boolean; original_removido_em: string | null;
}
export async function conferirVisitaEnvio(banco: SupabaseClient, visitaId: string, origemId: string, registroId: string) {
  const { data: visita, error } = await banco.from('visitas_sistematicas')
    .select('id,projeto_id,status,criado_em').eq('id', visitaId).is('excluido_em', null).maybeSingle();
  if (error || !visita || visita.status !== 'em_andamento') throw new ErroFotos('Visita em andamento indisponível para sua conta.', 403);
  const origem = await banco.from('visitas_sistematicas').select('projeto_id')
    .eq('id', origemId).is('excluido_em', null).maybeSingle();
  if (origem.error || origem.data?.projeto_id !== visita.projeto_id) throw new ErroFotos('A fotografia não pertence ao projeto deste trabalho.', 403);
  const registro = await banco.from('visitas_sistematicas_registros')
    .select('projeto_id,visita_origem_id,tipo,registrado_em,excluido_em').eq('id', registroId).maybeSingle();
  if (registro.error || (!registro.data && origemId !== visitaId)) throw new ErroFotos('Registro de origem indisponível.', 403);
  if (registro.data && (registro.data.excluido_em || registro.data.projeto_id !== visita.projeto_id || registro.data.visita_origem_id !== origemId ||
    (origemId !== visitaId && (registro.data.tipo !== 'Ocorrencia' || registro.data.registrado_em > visita.criado_em)))) {
    throw new ErroFotos('Este registro não pode receber fotografias neste trabalho.', 403);
  }
  return visita.projeto_id as string;
}

async function pastaPersistente(chave: string, nome: string, pai: string) {
  const banco = bancoFotosServidor();
  let { data, error } = await banco.from('fotografias_drive_pastas').select('drive_folder_id').eq('chave', chave).maybeSingle();
  if (error) throw new ErroFotos('Aplique a migration de fotografias do Google Drive no Supabase.', 503);
  if (!data) {
    const inserir = await banco.from('fotografias_drive_pastas').upsert({ chave, drive_folder_id: await gerarIdDrive() }, { onConflict: 'chave', ignoreDuplicates: true });
    if (inserir.error) throw new ErroFotos('Não foi possível reservar a pasta do projeto.', 503);
    ({ data, error } = await banco.from('fotografias_drive_pastas').select('drive_folder_id').eq('chave', chave).single());
    if (error || !data) throw new ErroFotos('Não foi possível confirmar a pasta do projeto.', 503);
  }
  // Create com ID reservado é idempotente, inclusive entre instâncias da Vercel.
  await criarPastaDrive(data.drive_folder_id, nome, pai);
  return data.drive_folder_id as string;
}
async function pastaDaVisita(envio: EnvioFotoDrive, bancoOrigem: SupabaseClient) {
  await conferirPastaDrive();
  if (envio.pasta_raiz !== configuracaoDrive().pasta) throw new ErroFotos('A pasta de destino mudou. Revise a configuração antes de retomar o envio.', 409);
  const visita = await dadosPastaVisita(bancoOrigem, envio.visita_id);
  if (visita.projetoId !== envio.projeto_id) throw new ErroFotos('O trabalho não pertence ao projeto das fotografias.', 409);
  const nomeProjeto = await dadosPastaProjeto(bancoOrigem, envio.projeto_id);
  const projeto = await pastaPersistente(`${envio.pasta_raiz}/projeto/${envio.projeto_id}`, nomeProjeto, envio.pasta_raiz);
  return pastaPersistente(`${envio.pasta_raiz}/visita/${envio.visita_id}`, visita.nome, projeto);
}
export async function obterEnvio(id: string, usuarioId: string) {
  const { data, error } = await bancoFotosServidor().from(TABELA_DRIVE).select('*').eq('upload_id', id).eq('autor_id', usuarioId).maybeSingle<EnvioFotoDrive>();
  if (error) throw new ErroFotos('Não foi possível consultar o envio da fotografia. Confira a migration do Drive.', 503);
  if (!data) throw new ErroFotos('Envio indisponível para sua conta.', 404);
  return data;
}
export async function criarEnvio(dados: {
  fotoId: string; registroId: string; visitaId: string; operacionalId: string; projetoId: string;
  usuarioId: string; tamanho: number; tipo: string; hash: string; path?: string; migracao?: boolean;
}) {
  const banco = bancoFotosServidor();
  const config = configuracaoDrive();
  const { data: anterior, error } = await banco.from(TABELA_DRIVE).select('*').eq('autor_id', dados.usuarioId)
    .eq('fotografia_id', dados.fotoId).eq('sha256', dados.hash).maybeSingle<EnvioFotoDrive>();
  if (error) throw new ErroFotos('Aplique a migration de fotografias do Google Drive no Supabase.', 503);
  if (anterior) {
    if (anterior.visita_id !== dados.visitaId || anterior.registro_id !== dados.registroId || anterior.projeto_id !== dados.projetoId ||
      anterior.tamanho_bytes !== dados.tamanho || anterior.tipo_mime !== dados.tipo) throw new ErroFotos('O envio anterior pertence a outro registro.', 409);
    return anterior;
  }
  const path = dados.path ?? `${dados.visitaId}/fotografias/${dados.fotoId}/drive-${randomUUID()}.${dados.tipo.split('/')[1]}`;
  const reserva = await banco.from(TABELA_DRIVE).upsert({
    storage_path: path, fotografia_id: dados.fotoId, registro_id: dados.registroId, visita_id: dados.visitaId,
    visita_operacional_id: dados.operacionalId, projeto_id: dados.projetoId, autor_id: dados.usuarioId,
    pasta_raiz: config.pasta, drive_file_id: await gerarIdDrive(), tamanho_bytes: dados.tamanho,
    tipo_mime: dados.tipo, sha256: dados.hash, origem_supabase: !!dados.migracao,
  }, { onConflict: 'autor_id,fotografia_id,sha256', ignoreDuplicates: true });
  if (reserva.error) {
    // Outra instância/admin pode ter reservado o mesmo caminho durante a migração.
    const existente = await banco.from(TABELA_DRIVE).select('*').eq('storage_path', path).maybeSingle<EnvioFotoDrive>();
    if (dados.migracao && existente.data?.sha256 === dados.hash) return existente.data;
    throw new ErroFotos('Não foi possível reservar o envio da fotografia.', 503);
  }
  const resultado = await banco.from(TABELA_DRIVE).select('*').eq('autor_id', dados.usuarioId)
    .eq('fotografia_id', dados.fotoId).eq('sha256', dados.hash).single<EnvioFotoDrive>();
  if (resultado.error || !resultado.data) throw new ErroFotos('O servidor não confirmou o envio.', 503);
  return resultado.data;
}
async function confirmar(envio: EnvioFotoDrive) {
  await conferirArquivoDrive(envio.drive_file_id, envio.tamanho_bytes, envio.tipo_mime, envio.sha256);
  const resultado = await bancoFotosServidor().from(TABELA_DRIVE).update({ confirmado_em: new Date().toISOString(), sessao_url: null })
    .eq('upload_id', envio.upload_id).select('storage_path').single();
  if (resultado.error || !resultado.data) throw new ErroFotos('O servidor ainda não confirmou a fotografia. Tente novamente.', 503);
  return { uploadId: envio.upload_id, offset: envio.tamanho_bytes, concluido: true, path: envio.storage_path };
}
export async function estadoEnvio(envio: EnvioFotoDrive, bancoOrigem: SupabaseClient): Promise<{ uploadId: string; offset: number; concluido: boolean; path: string }> {
  if (envio.confirmado_em) return { uploadId: envio.upload_id, offset: envio.tamanho_bytes, concluido: true, path: envio.storage_path };
  const arquivo = await metadadosDrive(envio.drive_file_id);
  if (arquivo) return confirmar(envio);
  if (!envio.sessao_url) {
    const pasta = await pastaDaVisita(envio, bancoOrigem);
    const sessao = await iniciarEnvioDrive(envio.drive_file_id, `${envio.fotografia_id}.${envio.tipo_mime.split('/')[1]}`, pasta, envio.tipo_mime, envio.tamanho_bytes);
    const atualizar = await bancoFotosServidor().from(TABELA_DRIVE).update({ sessao_url: sessao })
      .eq('upload_id', envio.upload_id).is('sessao_url', null).select('sessao_url');
    if (atualizar.error) throw new ErroFotos('Não foi possível guardar a retomada do envio.', 503);
    const consulta = await bancoFotosServidor().from(TABELA_DRIVE).select('sessao_url').eq('upload_id', envio.upload_id).single();
    if (!consulta.data?.sessao_url) throw new ErroFotos('Retomada de envio indisponível.', 503);
    envio = { ...envio, sessao_url: consulta.data.sessao_url };
  }
  const resposta = await solicitarDrive(envio.sessao_url!, { method: 'PUT', headers: { 'Content-Length': '0', 'Content-Range': `bytes */${envio.tamanho_bytes}` } });
  if (resposta.ok) return confirmar(envio);
  if (resposta.status === 404 || resposta.status === 410) {
    await bancoFotosServidor().from(TABELA_DRIVE).update({ sessao_url: null }).eq('upload_id', envio.upload_id).eq('sessao_url', envio.sessao_url);
    throw new ErroFotos('A sessão de envio expirou. Tente novamente para reiniciar a fotografia.', 409);
  }
  if (resposta.status !== 308) throw new ErroFotos('Não foi possível consultar o progresso da fotografia.', 503);
  const fim = resposta.headers.get('range')?.match(/^bytes=0-(\d+)$/)?.[1];
  const offset = fim ? Number(fim) + 1 : 0;
  if (!Number.isSafeInteger(offset) || offset > envio.tamanho_bytes) throw new ErroFotos('Progresso de envio inconsistente.', 503);
  return { uploadId: envio.upload_id, offset, concluido: false, path: envio.storage_path };
}
export async function enviarBloco(envio: EnvioFotoDrive, offset: number, bytes: Uint8Array, bancoOrigem: SupabaseClient) {
  if (!envio.sessao_url || envio.confirmado_em) return estadoEnvio(envio, bancoOrigem);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset % (256 * 1024) !== 0 || !bytes.length || bytes.length > TAMANHO_BLOCO ||
    offset + bytes.length > envio.tamanho_bytes || (offset + bytes.length < envio.tamanho_bytes && bytes.length % (256 * 1024) !== 0)) throw new ErroFotos('Bloco da fotografia inválido.');
  if (offset === 0 && !assinaturaImagem(bytes, envio.tipo_mime)) throw new ErroFotos('O conteúdo do arquivo não corresponde a uma fotografia válida.');
  const resposta = await solicitarDrive(envio.sessao_url, { method: 'PUT',
    headers: { 'Content-Type': envio.tipo_mime, 'Content-Length': String(bytes.length), 'Content-Range': `bytes ${offset}-${offset + bytes.length - 1}/${envio.tamanho_bytes}` },
    body: new Blob([bytes as Uint8Array<ArrayBuffer>]),
  });
  if (resposta.ok) return confirmar(envio);
  if (resposta.status !== 308) throw new ErroFotos('O envio foi interrompido. A fotografia permanece disponível para nova tentativa.', 503);
  const fim = resposta.headers.get('range')?.match(/^bytes=0-(\d+)$/)?.[1];
  const proximo = fim ? Number(fim) + 1 : 0;
  if (proximo <= offset || proximo > envio.tamanho_bytes) throw new ErroFotos('O Drive não confirmou o bloco enviado.', 409);
  return { uploadId: envio.upload_id, offset: proximo, concluido: false, path: envio.storage_path };
}
