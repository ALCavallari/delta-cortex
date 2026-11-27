import type { MeioAmbiental, TipoRegistro } from './index';

export interface FotografiaCampoArquivo {
  id: string;
  registroId: string;
  visitaId: string;
  projetoId: string;
  identificacaoVisita: string;
  dataVisita: string;
  capturadaEm: string;
  tipo: TipoRegistro;
  meio: MeioAmbiental;
  descricao: string;
  tamanhoBytes: number;
  tipoMime: 'image/jpeg' | 'image/png' | 'image/webp';
  storagePath: string;
}
