import { createHash } from 'node:crypto';
import { acessoFotos, bancoFotosServidor, idFotoValido, respostaErroFotos } from '@/lib/google-drive/acesso';
import { assinaturaImagem, conferirArquivoDrive, ErroFotos, LIMITE_FOTO, TABELA_DRIVE, TAMANHO_BLOCO } from '@/lib/google-drive/drive';
import { criarEnvio, enviarBloco, estadoEnvio, type EnvioFotoDrive } from '@/lib/google-drive/envios';

export const maxDuration = 300;
const BUCKET = 'delta-cortex-visitas-sistematicas';

export async function GET(request: Request) {
  try {
    const acesso = await acessoFotos(request, false, true);
    const cursor = new URL(request.url).searchParams.get('cursor');
    if (cursor && !idFotoValido(cursor)) throw new ErroFotos('Cursor inválido.');
    const banco = bancoFotosServidor();
    // A origem usa os grants/RLS já existentes para o administrador autenticado.
    // A chave de serviço fica restrita aos vínculos privados e ao Storage.
    let q = acesso.banco.from('visitas_sistematicas_fotografias').select('id,nome_arquivo,tamanho_bytes,storage_path')
      .eq('storage_bucket', BUCKET).order('id').limit(100);
    if (cursor) q = q.gt('id', cursor);
    const fotos = await q;
    if (fotos.error) {
      const codigo = /^[A-Z0-9]{5,12}$/.test(fotos.error.code ?? '') ? ` Código: ${fotos.error.code}.` : '';
      throw new ErroFotos(`Não foi possível consultar as fotografias para migração.${codigo}`, 503);
    }
    const linhas = fotos.data ?? [];
    const mapas = linhas.length ? await banco.from(TABELA_DRIVE).select('storage_path,confirmado_em,origem_supabase,original_removido_em')
      .in('storage_path', linhas.map(f => f.storage_path)) : { data: [], error: null };
    if (mapas.error) throw new ErroFotos('Aplique a migration das fotografias no Google Drive.', 503);
    const porPath = new Map((mapas.data ?? []).map(m => [m.storage_path,m]));
    return Response.json({ itens: linhas.map(f => ({ id: f.id, nome: f.nome_arquivo, tamanho: f.tamanho_bytes,
      migrada: !!porPath.get(f.storage_path)?.confirmado_em,
      podeLiberar: !!porPath.get(f.storage_path)?.confirmado_em && !!porPath.get(f.storage_path)?.origem_supabase && !porPath.get(f.storage_path)?.original_removido_em,
    })), proximo: linhas.length === 100 ? linhas[linhas.length - 1].id : null }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (erro) { return respostaErroFotos(erro); }
}

export async function POST(request: Request) {
  try {
    const acesso = await acessoFotos(request, true, true);
    const texto = await request.text();
    if (texto.length > 1024) throw new ErroFotos('Solicitação inválida.');
    const { id, acao } = JSON.parse(texto);
    if (!idFotoValido(id) || !['copiar','liberar'].includes(acao)) throw new ErroFotos('Solicitação inválida.');
    const banco = bancoFotosServidor();
    // Inclui fotos logicamente excluídas: seus arquivos e referências históricas são preservados.
    const original = await acesso.banco.from('visitas_sistematicas_fotografias').select('*').eq('id', id).single();
    const foto = original.data;
    if (original.error || !foto || foto.storage_bucket !== BUCKET || foto.tamanho_bytes > LIMITE_FOTO) throw new ErroFotos('Fotografia de origem indisponível.', 404);
    const mapa = await banco.from(TABELA_DRIVE).select('*').eq('storage_path', foto.storage_path).maybeSingle<EnvioFotoDrive>();
    if (mapa.error) throw new ErroFotos('Aplique a migration das fotografias no Google Drive.', 503);
    if (acao === 'liberar') {
      if (!mapa.data?.confirmado_em || !mapa.data.origem_supabase) throw new ErroFotos('Esta fotografia ainda não possui uma cópia de migração confirmada.', 409);
      await conferirArquivoDrive(mapa.data.drive_file_id, mapa.data.tamanho_bytes, mapa.data.tipo_mime, mapa.data.sha256);
      if (!mapa.data.original_removido_em) {
        const existente = await banco.storage.from(BUCKET).exists(foto.storage_path);
        if (existente.error) {
          const erro = existente.error as { code?: string; status?: number };
          // Retoma também quando a remoção terminou, mas sua confirmação no banco falhou.
          if (erro.code !== 'NoSuchKey' && !(erro.status === 404 && erro.code === undefined)) {
            throw new ErroFotos('Não foi possível conferir o arquivo original.', 503);
          }
        }
        if (existente.data) {
          const arquivo = await banco.storage.from(BUCKET).download(foto.storage_path);
          if (arquivo.error || !arquivo.data) throw new ErroFotos('Não foi possível conferir a integridade do arquivo original.', 503);
          const hash = createHash('sha256').update(Buffer.from(await arquivo.data.arrayBuffer())).digest('hex');
          if (hash !== mapa.data.sha256) throw new ErroFotos('O original foi alterado depois da cópia. A liberação foi bloqueada.', 409);
          const remocao = await banco.storage.from(BUCKET).remove([foto.storage_path]);
          if (remocao.error) throw new ErroFotos('Não foi possível liberar o arquivo original no Supabase.', 503);
        }
        const marcacao = await banco.from(TABELA_DRIVE).update({ original_removido_em: new Date().toISOString() })
          .eq('storage_path', foto.storage_path).select('storage_path').single();
        if (marcacao.error) throw new ErroFotos('A cópia está segura no Drive, mas a confirmação de liberação precisa ser repetida.', 503);
      }
      return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    if (mapa.data?.confirmado_em) {
      await conferirArquivoDrive(mapa.data.drive_file_id, mapa.data.tamanho_bytes, mapa.data.tipo_mime, mapa.data.sha256);
      return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    const origem = await acesso.banco.from('visitas_sistematicas').select('projeto_id').eq('id', foto.visita_id).single();
    if (origem.error || !origem.data) throw new ErroFotos('Projeto da fotografia indisponível.', 409);
    const arquivo = await banco.storage.from(BUCKET).download(foto.storage_path);
    if (arquivo.error || !arquivo.data) throw new ErroFotos('Não foi possível baixar a fotografia original para migração.', 503);
    const bytes = new Uint8Array(await arquivo.data.arrayBuffer());
    if (bytes.length !== foto.tamanho_bytes || !assinaturaImagem(bytes, foto.tipo_mime)) throw new ErroFotos('A fotografia original está incompleta ou possui formato inconsistente.', 409);
    const hash = createHash('sha256').update(bytes).digest('hex');
    const envio = mapa.data ?? await criarEnvio({
      fotoId: foto.id, registroId: foto.registro_id, visitaId: foto.visita_id, operacionalId: foto.visita_id,
      projetoId: origem.data.projeto_id, usuarioId: acesso.usuarioId, tamanho: bytes.length, tipo: foto.tipo_mime,
      hash, path: foto.storage_path, migracao: true,
    });
    if (envio.sha256 !== hash) throw new ErroFotos('O original foi alterado durante a migração. Nenhum arquivo foi removido.', 409);
    let estado = await estadoEnvio(envio, acesso.banco);
    while (!estado.concluido) {
      const atual = await banco.from(TABELA_DRIVE).select('*').eq('storage_path', envio.storage_path).single<EnvioFotoDrive>();
      if (atual.error || !atual.data) throw new ErroFotos('O servidor não confirmou o envio da migração.', 503);
      estado = await enviarBloco(atual.data, estado.offset, bytes.subarray(estado.offset, Math.min(estado.offset + TAMANHO_BLOCO, bytes.length)), acesso.banco);
    }
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (erro) { return respostaErroFotos(erro); }
}
