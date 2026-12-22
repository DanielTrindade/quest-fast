import { Hand, Ruler } from '@phosphor-icons/react';
import { Button } from './Button';

/**
 * Takes the map's ruler in hand and puts it away (#193), beside the map, for
 * everyone at the table. Presentational: the map measures, the screen sends.
 */
export function RulerTool({ measuring, onMeasuringChange, shared = true, fogged = false }: {
  measuring: boolean;
  onMeasuringChange: (measuring: boolean) => void;
  /** The scene is open for the table; the master may measure on one that is not. */
  shared?: boolean;
  /** The master's, with the fog on: what passes under it does not reach the players. */
  fogged?: boolean;
}) {
  return (
    <section aria-label="Régua" className="grid min-w-0 gap-2">
      <Button variant="secondary" onClick={() => onMeasuringChange(!measuring)}>
        {measuring
          ? <><Hand size={18} aria-hidden="true" /> Voltar a mover o mapa</>
          : <><Ruler size={18} aria-hidden="true" /> Medir distância</>}
      </Button>
      {measuring && (
        <p className="m-0 text-small text-text-secondary">
          Pressione numa casa e arraste até outra. Pressione de novo para fazer uma curva.
          {' '}{shared
            ? 'A mesa vê a régua, que some 5 segundos depois de soltar.'
            : 'Ela some 5 segundos depois de soltar. A cena está fechada para a mesa: só você vê.'}
          {shared && fogged && ' Se passar por baixo do fog, só você a vê.'}
        </p>
      )}
    </section>
  );
}
