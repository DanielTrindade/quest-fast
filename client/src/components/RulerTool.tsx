import { Hand, Path } from '@phosphor-icons/react';
import { Button } from './Button';

/**
 * Takes the map's ruler in hand and puts it away (#193), beside the map, for
 * everyone at the table. Presentational: the map measures, the screen sends.
 */
export function RulerTool({ measuring, onMeasuringChange, fogged = false }: {
  measuring: boolean;
  onMeasuringChange: (measuring: boolean) => void;
  /** The master's, with the fog on: what passes under it does not reach the players. */
  fogged?: boolean;
}) {
  return (
    <section aria-label="Régua" className="grid min-w-0 gap-2">
      <Button variant="secondary" onClick={() => onMeasuringChange(!measuring)}>
        {measuring
          ? <><Hand size={18} aria-hidden="true" /> Voltar a mover o mapa</>
          : <><Path size={18} aria-hidden="true" /> Medir distância</>}
      </Button>
      {measuring && (
        <p className="m-0 text-small text-text-secondary">
          Pressione numa casa e arraste até outra. Pressione de novo para fazer uma curva.
          {' '}A mesa vê a régua, que some 5 segundos depois de soltar.
          {fogged && ' Se passar por baixo do fog, só você a vê.'}
        </p>
      )}
    </section>
  );
}
