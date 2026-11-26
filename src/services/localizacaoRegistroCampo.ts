import type { CoordenadasUTM, RegistroCampo } from '@/types';
import { converterParaUTM, converterUTMParaGeografica, lerMetrosBR } from './utm';

export interface PosicaoRegistroCampo {
  latitude: number;
  longitude: number;
  utm: CoordenadasUTM;
}
export interface CamposUTMRegistro {
  easting: string;
  northing: string;
  zona: string;
  hemisferio: '' | 'N' | 'S';
}
type CoordenadasRegistro = Pick<RegistroCampo, 'latitude' | 'longitude' | 'utmZona' | 'utmHemisferio' | 'utmEasting' | 'utmNorthing' | 'referenciaGeodesica'>;

/** Mantém a posição geográfica original; apenas apresenta seu equivalente SIRGAS 2000. */
export function posicaoInicialRegistro(latitude: number | null, longitude: number | null, registro?: CoordenadasRegistro): PosicaoRegistroCampo | null {
  const lat = registro?.latitude ?? latitude;
  const lng = registro?.longitude ?? longitude;
  if (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -80 || lat > 84 || Math.abs(lng) > 180) return null;
  try {
    let utm = converterParaUTM(lat, lng, false, 'SIRGAS 2000');
    if (registro?.referenciaGeodesica === 'SIRGAS 2000' &&
      [registro.utmEasting, registro.utmNorthing, registro.utmZona].every(Number.isFinite)) {
      utm = { ...utm, zona: registro.utmZona, hemisferio: registro.utmHemisferio,
        easting: registro.utmEasting, northing: registro.utmNorthing };
    }
    utm.formatado = `Zona ${utm.zona}${utm.hemisferio} · E: ${utm.easting.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} m · N: ${utm.northing.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} m`;
    return { latitude: lat, longitude: lng, utm };
  } catch { return null; }
}

export function camposDaPosicao(posicao: PosicaoRegistroCampo | null): CamposUTMRegistro {
  const formato = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 12, useGrouping: true });
  return posicao ? { easting: formato(posicao.utm.easting), northing: formato(posicao.utm.northing),
    zona: String(posicao.utm.zona), hemisferio: posicao.utm.hemisferio }
    : { easting: '', northing: '', zona: '', hemisferio: '' };
}

export function resolverLocalizacaoRegistro(manual: boolean, campos: CamposUTMRegistro, inicial: PosicaoRegistroCampo | null) {
  if (!manual) return { posicao: inicial, erro: inicial ? '' : 'Sem posição GPS válida. Habilite Localização manual e informe as coordenadas UTM SIRGAS 2000.' };
  if (!campos.easting.trim() || !campos.northing.trim() || !campos.zona || !campos.hemisferio) {
    return { posicao: null, erro: 'Preencha E, N, fuso UTM e hemisfério em SIRGAS 2000.' };
  }
  const easting = lerMetrosBR(campos.easting);
  const northing = lerMetrosBR(campos.northing);
  const zona = Number(campos.zona);
  try {
    const geografica = converterUTMParaGeografica(easting, northing, zona, campos.hemisferio, 'SIRGAS 2000');
    // Não desloca um registro existente por arredondamento de exibição ao editar somente o texto.
    const camposIniciais = camposDaPosicao(inicial);
    if (inicial && (Object.keys(campos) as (keyof CamposUTMRegistro)[]).every(k => campos[k] === camposIniciais[k])) {
      return { posicao: inicial, erro: '' };
    }
    const utm: CoordenadasUTM = { zona, hemisferio: campos.hemisferio, easting, northing,
      referenciaGeodesica: 'SIRGAS 2000',
      formatado: `Zona ${zona}${campos.hemisferio} · E: ${easting.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} m · N: ${northing.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} m`,
    };
    return { posicao: { ...geografica, utm }, erro: '' };
  } catch (e) {
    return { posicao: null, erro: e instanceof Error ? e.message : 'Informe coordenadas UTM SIRGAS 2000 válidas.' };
  }
}
