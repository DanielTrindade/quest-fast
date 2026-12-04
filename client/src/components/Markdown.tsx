import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '../lib/utils';

/** Only these leave the page from a link; anything else (javascript:, data:) is dropped. */
const SAFE_LINK = /^(https?:|mailto:)/i;

function safeUrl(url: string) {
  const clean = defaultUrlTransform(url);
  return SAFE_LINK.test(clean) ? clean : '';
}

type MdNode = { type: string; value?: string; children?: MdNode[] };

/**
 * Raw HTML in the text becomes plain text: `<script>` reads as written and is
 * never interpreted, and nothing the master typed silently disappears.
 */
function htmlAsText() {
  return (tree: unknown) => walk(tree as MdNode);
}

function walk(node: MdNode) {
  if (node.type === 'html') node.type = 'text';
  node.children?.forEach(walk);
}

const components: Components = {
  a: ({ href, children }) =>
    href ? (
      <a href={href} target="_blank" rel="noopener noreferrer"
        className="text-accent-text underline underline-offset-2 [overflow-wrap:anywhere] hover:text-foreground">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  // A picture in the text would load from anyone's server on every player's
  // screen: it becomes a link to it instead.
  img: ({ src, alt }) => {
    const href = typeof src === 'string' ? safeUrl(src) : '';
    const label = alt || 'imagem';
    return href ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className="text-accent-text underline underline-offset-2 [overflow-wrap:anywhere]">
        {label} (imagem externa)
      </a>
    ) : (
      <span>{label}</span>
    );
  },
  h1: ({ children }) => <h3 className="font-display text-h2 font-semibold">{children}</h3>,
  h2: ({ children }) => <h4 className="font-display text-body font-semibold">{children}</h4>,
  h3: ({ children }) => <h5 className="font-semibold">{children}</h5>,
  h4: ({ children }) => <h6 className="font-semibold">{children}</h6>,
  h5: ({ children }) => <h6 className="font-semibold">{children}</h6>,
  h6: ({ children }) => <h6 className="font-semibold">{children}</h6>,
  ul: ({ children }) => <ul className="m-0 grid list-disc gap-1 ps-6">{children}</ul>,
  ol: ({ children }) => <ol className="m-0 grid list-decimal gap-1 ps-6">{children}</ol>,
  blockquote: ({ children }) => (
    <blockquote className="m-0 grid gap-2 border-s-2 border-border-strong ps-4 text-text-secondary">{children}</blockquote>
  ),
  code: ({ children }) => <code className="rounded-control bg-surface-secret px-1 font-mono text-small">{children}</code>,
  pre: ({ children }) => (
    <pre className="m-0 overflow-x-auto rounded-control border border-border bg-surface-secret p-3 font-mono text-small [&_code]:bg-transparent [&_code]:p-0">
      {children}
    </pre>
  ),
  hr: () => <hr className="w-full border-border" />,
  table: ({ children }) => (
    <div className="max-w-full overflow-x-auto">
      <table className="border-collapse text-small [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-1 [&_th]:text-start">
        {children}
      </table>
    </div>
  ),
};

/**
 * Markdown written by the master, shown to the table. Raw HTML is never
 * interpreted (no `rehype-raw`): a `<script>` in the text shows as text.
 * Links open apart and only to http, https or mailto; headings start one
 * level under the entry's own title.
 */
export function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div data-slot="markdown" className={cn('grid min-w-0 gap-3 [overflow-wrap:anywhere] [&_p]:m-0', className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm, htmlAsText]} urlTransform={safeUrl} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
