import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { bancoFotosServidor } from './acesso';
import { configuracaoDrive, ErroFotos, renomearPastaDrive } from './drive';

export function nomePastaProjeto(nome: string) {
  const resultado = nome.trim();
  if (!resultado) throw new ErroFotos('O projeto precisa ter um nome para organizar as fotografias.', 409);
  return resultado;
}
export function nomePastaData(data: string) {
  // data_visita é DATE: não converter para o fuso do servidor ou do aparelho.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new ErroFotos('Data do trabalho inválida para organizar as fotografias.', 409);
  const instante = new Date(`${data}T00:00:00.000Z`);
  if (!Number.isFinite(instante.getTime()) || instante.toISOString().slice(0, 10) !== data) throw new ErroFotos('Data do trabalho inválida para organizar as fotografias.', 409);
  return data.replaceAll('-', '_');
}
export async function dadosPastaProjeto(banco: SupabaseClient, projetoId: string) {
  const { data, error } = await banco.from('projetos').select('nome').eq('id', projetoId).maybeSingle();
  if (error || !data || typeof data.nome !== 'string') throw new ErroFotos('Não foi possível consultar o nome do projeto para organizar as fotografias.', 503);
  return nomePastaProjeto(data.nome);
}
export async function dadosPastaVisita(banco: SupabaseClient, visitaId: string) {
  const { data, error } = await banco.from('visitas_sistematicas').select('projeto_id,data_visita').eq('id', visitaId).maybeSingle();
  if (error || !data || typeof data.data_visita !== 'string') throw new ErroFotos('Não foi possível consultar a data do trabalho para organizar as fotografias.', 503);
  return { projetoId: data.projeto_id as string, nome: nomePastaData(data.data_visita) };
}
export async function atualizarPastaExistente(banco: SupabaseClient, tipo: 'projeto' | 'visita', id: string) {
  const raiz = configuracaoDrive().pasta;
  let nome: string; let pai = raiz;
  const servidor = bancoFotosServidor();
  if (tipo === 'projeto') nome = await dadosPastaProjeto(banco, id);
  else {
    const visita = await dadosPastaVisita(banco, id);
    nome = visita.nome;
    const projeto = await servidor.from('fotografias_drive_pastas').select('drive_folder_id')
      .eq('chave', `${raiz}/projeto/${visita.projetoId}`).maybeSingle();
    if (projeto.error || !projeto.data) throw new ErroFotos('Pasta do projeto indisponível para atualização.', 409);
    pai = projeto.data.drive_folder_id;
  }
  const pasta = await servidor.from('fotografias_drive_pastas').select('drive_folder_id')
    .eq('chave', `${raiz}/${tipo}/${id}`).maybeSingle();
  if (pasta.error || !pasta.data) throw new ErroFotos('Pasta de fotografias indisponível para atualização.', 404);
  await renomearPastaDrive(pasta.data.drive_folder_id, nome, pai);
  return nome;
}
