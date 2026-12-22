import { acessoFotos, bancoFotosServidor, respostaErroFotos } from '@/lib/google-drive/acesso';
import { conferirPastaDrive, ErroFotos, TABELA_DRIVE } from '@/lib/google-drive/drive';

export async function GET(request: Request) {
  try {
    await acessoFotos(request, false, true);
    const banco = bancoFotosServidor();
    const consulta = await banco.from(TABELA_DRIVE).select('storage_path').limit(0);
    if (consulta.error) throw new ErroFotos('Aplique a migration das fotografias no Google Drive.', 503);
    await conferirPastaDrive();
    return Response.json({ mensagem: 'Conexão com o Drive compartilhado confirmada. Novas fotografias serão enviadas ao Google Drive.' },
      { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (erro) { return respostaErroFotos(erro); }
}
