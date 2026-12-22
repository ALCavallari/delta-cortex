import type { FotografiaCampoArquivo, PeriodoFotografiasCampo } from '@/types/fotografiasCampo';
import { validarPeriodoFotografias } from './fotografiasConsulta';
import { acessoOperacional, bancoOperacional, confirmarLinha, listarPaginas } from './supabaseOperacional';
import { BUCKET_VISITAS } from './arquivosSupabase';
import { baixarFotografia } from './fotografiasArmazenamento';

type LinhaFoto = {
  id: string; registro_id: string; visita_id: string; capturada_em: string; tamanho_bytes: number;
  tipo_mime: FotografiaCampoArquivo['tipoMime']; storage_bucket: string; storage_path: string;
  visitas_sistematicas_registros: {
    projeto_id: string; tipo: FotografiaCampoArquivo['tipo']; meio_ambiental: FotografiaCampoArquivo['meio']; descricao: string;
    visitas_sistematicas: { id: string; identificacao: string; data_visita: string };
  };
};
const campos = `id,registro_id,visita_id,capturada_em,tamanho_bytes,tipo_mime,storage_bucket,storage_path,
  visitas_sistematicas_registros!inner(projeto_id,tipo,meio_ambiental,descricao,
    visitas_sistematicas!inner(id,identificacao,data_visita))`;

async function acessoFotografias() {
  const perfil = await acessoOperacional();
  if (!['admin', 'editor', 'leitor', 'tecnico'].includes(perfil)) throw new Error('Seu perfil não tem acesso às fotografias de campo.');
}
function consultaFotos(projetoId: string) {
  return bancoOperacional().from('visitas_sistematicas_fotografias').select(campos)
    .eq('visitas_sistematicas_registros.projeto_id', projetoId)
    .is('excluido_em', null).is('visitas_sistematicas_registros.excluido_em', null)
    .is('visitas_sistematicas_registros.visitas_sistematicas.excluido_em', null);
}
function fotoDaLinha(f: LinhaFoto): FotografiaCampoArquivo {
  const registro = f.visitas_sistematicas_registros;
  if (f.storage_bucket !== BUCKET_VISITAS || f.visita_id !== registro.visitas_sistematicas.id) {
    throw new Error('Uma fotografia está com vínculo de armazenamento inválido.');
  }
  return { id: f.id, registroId: f.registro_id, visitaId: f.visita_id, projetoId: registro.projeto_id,
    capturadaEm: f.capturada_em, tamanhoBytes: f.tamanho_bytes, tipoMime: f.tipo_mime, storagePath: f.storage_path,
    identificacaoVisita: registro.visitas_sistematicas.identificacao, dataVisita: registro.visitas_sistematicas.data_visita,
    tipo: registro.tipo, meio: registro.meio_ambiental, descricao: registro.descricao };
}

export const FotografiasCampoRepository = {
  async listar(projetoId: string, visitaId?: string, periodo: PeriodoFotografiasCampo = {}) {
    if (!projetoId) throw new Error('Selecione um empreendimento para consultar fotografias.');
    const erroPeriodo = validarPeriodoFotografias(periodo);
    if (erroPeriodo) throw new Error(erroPeriodo);
    await acessoFotografias();
    const linhas = await listarPaginas<LinhaFoto>(ultimo => {
      let q = consultaFotos(projetoId).order('id').limit(500);
      if (visitaId) q = q.eq('visita_id', visitaId);
      if (periodo.dataInicio) q = q.gte('visitas_sistematicas_registros.visitas_sistematicas.data_visita', periodo.dataInicio);
      if (periodo.dataFim) q = q.lte('visitas_sistematicas_registros.visitas_sistematicas.data_visita', periodo.dataFim);
      if (ultimo) q = q.gt('id', ultimo);
      return q.returns<LinhaFoto[]>();
    }, 'listar fotografias');
    return linhas.map(fotoDaLinha).sort((a, b) => a.dataVisita.localeCompare(b.dataVisita)
      || a.visitaId.localeCompare(b.visitaId) || a.capturadaEm.localeCompare(b.capturadaEm) || a.id.localeCompare(b.id));
  },
  async baixar(foto: FotografiaCampoArquivo) {
    // Revalida o registro ativo antes de ler o objeto privado, inclusive para o autor da foto.
    const atual = fotoDaLinha(confirmarLinha(await consultaFotos(foto.projetoId).eq('id', foto.id)
      .eq('visita_id', foto.visitaId).maybeSingle<LinhaFoto>(), 'consultar a fotografia para download'));
    const blob = await baixarFotografia(atual.id);
    if (!blob.size) throw new Error('Uma das fotografias está vazia. O download não foi concluído.');
    return blob;
  },
};
