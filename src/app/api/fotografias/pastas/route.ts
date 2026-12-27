import { acessoFotos, bancoFotosServidor, idFotoValido, respostaErroFotos } from '@/lib/google-drive/acesso';
import { configuracaoDrive, conferirPastaDrive, ErroFotos } from '@/lib/google-drive/drive';
import { atualizarPastaExistente } from '@/lib/google-drive/pastas';

export const maxDuration = 120;
export async function GET(request: Request) {
  try {
    await acessoFotos(request, false, true);
    const raiz = configuracaoDrive().pasta;
    const cursor = new URL(request.url).searchParams.get('cursor');
    if (cursor && (cursor.length > 512 || !cursor.startsWith(`${raiz}/`) || [...cursor].some(c => c.charCodeAt(0) < 32))) throw new ErroFotos('Cursor de pastas inválido.');
    let consulta = bancoFotosServidor().from('fotografias_drive_pastas').select('chave')
      .like('chave', `${raiz.replaceAll('_', '\\_')}/%`).order('chave').limit(100);
    if (cursor) consulta = consulta.gt('chave', cursor);
    const { data, error } = await consulta;
    if (error) throw new ErroFotos('Não foi possível consultar as pastas das fotografias.', 503);
    const linhas = data ?? [];
    const itens = linhas.flatMap(linha => {
      const partes = linha.chave.slice(raiz.length + 1).split('/');
      return linha.chave.startsWith(`${raiz}/`) && partes.length === 2 &&
        ['projeto','visita'].includes(partes[0]) && idFotoValido(partes[1])
        ? [{ tipo: partes[0], id: partes[1] }] : [];
    });
    return Response.json({ itens, proximo: linhas.length === 100 ? linhas[linhas.length - 1].chave : null },
      { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (erro) { return respostaErroFotos(erro); }
}
export async function POST(request: Request) {
  try {
    const acesso = await acessoFotos(request, true, true);
    const texto = await request.text();
    if (texto.length > 1024) throw new ErroFotos('Solicitação de pasta inválida.');
    const { tipo, id } = JSON.parse(texto);
    if ((tipo !== 'projeto' && tipo !== 'visita') || !idFotoValido(id)) throw new ErroFotos('Solicitação de pasta inválida.');
    await conferirPastaDrive();
    const nome = await atualizarPastaExistente(acesso.banco, tipo, id);
    return Response.json({ nome }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (erro) { return respostaErroFotos(erro); }
}
