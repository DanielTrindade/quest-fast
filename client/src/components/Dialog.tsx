import type { ReactElement, ReactNode } from 'react';
import { Dialog as Root, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';

export function Dialog({ trigger, title, description, children, open, onOpenChange, className, modal }: {
  trigger?: ReactElement; title: string; description: string; children: ReactNode;
  open?: boolean; onOpenChange?: (open: boolean) => void; className?: string;
  /** False only where the page around must stay readable, as in the Storybook checks. */
  modal?: boolean;
}) {
  return <Root open={open} onOpenChange={onOpenChange} modal={modal}>
    {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
    <DialogContent className={className}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <div className="min-w-0">{children}</div>
    </DialogContent>
  </Root>;
}
