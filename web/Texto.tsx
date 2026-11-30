import Markdown from 'react-markdown';

// Text the model or the docente wrote, read as markdown. A link in it opens apart, so the memoria stays where it was.
export function Texto({ texto, className = '' }: { texto: string; className?: string }) {
  return (
    <div className={`markdown ${className}`}>
      <Markdown
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {texto}
      </Markdown>
    </div>
  );
}
