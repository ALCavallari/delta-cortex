import { acessoFotos, bancoFotosServidor, idFotoValido, respostaErroFotos } from '@/lib/google-drive/acesso';
import { baixarDrive, ErroFotos, TABELA_DRIVE } from '@/lib/google-drive/drive';

export const maxDuration = 120;
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { banco } = await acessoFotos(request);
    const { id } = await context.params;
    if (!idFotoValido(id)) throw new ErroFotos('Fotografia inválida.');
    // O cliente nunca escolhe o fileId do Google. O vínculo é consultado após RLS.
    // Não filtrar o registro pai: a visita também carrega o histórico de excluídos,
    // cujas fotografias ativas continuam autorizadas pelas políticas do projeto.
    const { data: foto, error } = await banco.from('visitas_sistematicas_fotografias')
      .select('storage_bucket,storage_path,tipo_mime')
      .eq('id', id).is('excluido_em', null).maybeSingle();
    if (error) {
      const codigo = /^[A-Z0-9]{5,12}$/.test(error.code ?? '') ? ` Código: ${error.code}.` : '';
      throw new ErroFotos(`Não foi possível consultar a fotografia.${codigo}`, 503);
    }
    if (!foto) throw new ErroFotos('Fotografia indisponível para sua conta.', 404);
    const vinculo = await bancoFotosServidor().from(TABELA_DRIVE).select('drive_file_id,confirmado_em')
      .eq('storage_path', foto.storage_path).maybeSingle();
    if (vinculo.error) throw new ErroFotos('Aplique a migration das fotografias no Google Drive.', 503);
    const headers = { 'Content-Type': foto.tipo_mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
    if (vinculo.data?.confirmado_em) {
      const arquivo = await baixarDrive(vinculo.data.drive_file_id);
      return new Response(arquivo.body, { headers });
    }
    const original = await banco.storage.from(foto.storage_bucket).download(foto.storage_path);
    if (original.error || !original.data) throw new ErroFotos('Não foi possível carregar a fotografia original.', 503);
    return new Response(original.data.stream(), { headers });
  } catch (erro) { return respostaErroFotos(erro); }
}
