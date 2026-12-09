import { Archive } from '@phosphor-icons/react';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { dialogActions } from './layout-styles';

/**
 * The master's way out of a campaign made by mistake, or one that ended: one
 * confirmation, since reopening undoes it (#197). Controlled, so the screen
 * closes it once the server agrees.
 */
export function ArchiveCampaignDialog({ campaignName, open, onOpenChange, onConfirm, pending = false, error, modal, withTrigger = true }: {
  campaignName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  pending?: boolean;
  /** Why archiving failed, already in Portuguese. */
  error?: string;
  /** Only for the Storybook checks, which show the dialog open and not modal. */
  modal?: boolean;
  /** False when something else opens it. */
  withTrigger?: boolean;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      modal={modal}
      trigger={withTrigger ? (
        <Button variant="secondary">
          <Archive size={18} aria-hidden="true" />
          Arquivar mesa
        </Button>
      ) : undefined}
      title={`Arquivar ${campaignName}?`}
      description="A mesa fica só para leitura: ninguém rola dados, mexe em fichas, combate ou mundo, nem entra pelo convite. Você pode reabrir quando quiser, e tudo volta como estava."
    >
      {error && <p role="alert" className="m-0 text-small text-danger-text">{error}</p>}
      <div className={dialogActions}>
        <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancelar</Button>
        <Button loading={pending} onClick={onConfirm}>
          <Archive size={18} aria-hidden="true" />
          Arquivar mesa
        </Button>
      </div>
    </Dialog>
  );
}
