import type { FotografiaCampoArquivo, PastaFotografiasVisita, PeriodoFotografiasCampo } from '@/types/fotografiasCampo';

export function validarPeriodoFotografias({ dataInicio, dataFim }: PeriodoFotografiasCampo) {
  for (const data of [dataInicio, dataFim]) {
    if (!data) continue;
    const d = new Date(`${data}T12:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || data < '1900-01-01' || data > '9999-12-31'
      || !Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== data) return 'Informe datas válidas para o período.';
  }
  return dataInicio && dataFim && dataInicio > dataFim ? 'A data inicial deve ser anterior ou igual à data final.' : '';
}

export function agruparFotografiasPorVisita(fotos: FotografiaCampoArquivo[]): PastaFotografiasVisita[] {
  const grupos = new Map<string, PastaFotografiasVisita>();
  for (const foto of fotos) {
    let grupo = grupos.get(foto.visitaId);
    if (!grupo) {
      grupo = { visitaId: foto.visitaId, identificacao: foto.identificacaoVisita, data: foto.dataVisita, fotos: [], tamanhoBytes: 0 };
      grupos.set(foto.visitaId, grupo);
    }
    grupo.fotos.push(foto);
    grupo.tamanhoBytes += foto.tamanhoBytes;
  }
  return [...grupos.values()].sort((a, b) => b.data.localeCompare(a.data) || a.identificacao.localeCompare(b.identificacao, 'pt-BR') || a.visitaId.localeCompare(b.visitaId));
}
