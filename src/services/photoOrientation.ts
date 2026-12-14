/** Não gira novamente os frames que o navegador já entregou na orientação correta. */
export function rotacaoFrameFoto(width: number, height: number, horizontal: boolean, angle: number): number {
  if (width === height || (width > height) === horizontal) return 0;
  const normalizado = ((angle % 360) + 360) % 360;
  return normalizado === 270 ? -90 : 90;
}

export function orientacaoDaCamera() {
  const orientacao = window.screen.orientation;
  const legado = (window as Window & { orientation?: number }).orientation;
  const angle = orientacao?.angle ?? legado ?? 0;
  const horizontal = orientacao?.type ? orientacao.type.startsWith('landscape') :
    typeof legado === 'number' ? Math.abs(legado) === 90 : window.matchMedia('(orientation: landscape)').matches;
  return { horizontal, angle };
}
