import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { Copy, Check } from 'lucide-react';
import 'katex/dist/katex.min.css';
import 'highlight.js/styles/github-dark.css';

interface RichTutorMessageProps {
  content: string;
}

const CodeBlockWithCopy: React.FC<{
  children?: React.ReactNode;
}> = ({ children }) => {
  const [copied, setCopied] = useState(false);

  const extractText = (node: React.ReactNode): string => {
    if (typeof node === 'string') return node;
    if (typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(extractText).join('');
    if (React.isValidElement(node)) {
      const props = node.props as { children?: React.ReactNode };
      return extractText(props.children);
    }
    return '';
  };

  const codeText = extractText(children).replace(/\n$/, '');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="my-3 rounded-sm overflow-hidden border border-[#3E2A1D] bg-[#1F150E]">
      <div className="flex items-center justify-end px-3 py-1.5 bg-[#2B1D14] border-b border-[#3E2A1D]">
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 text-[11px] font-mono-time text-[#E6D6BE] hover:text-[#FBF5EC] transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-[#8FD19E]" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-xs leading-relaxed font-mono-time text-[#F5EBDC] m-0">
        {children}
      </pre>
    </div>
  );
};

export const RichTutorMessage: React.FC<RichTutorMessageProps> = ({ content }) => {
  return (
    <div className="text-[13.5px] sm:text-sm leading-relaxed text-[var(--ink-primary)] space-y-2.5 break-words [&_.katex-display]:my-3 [&_.katex-display]:overflow-x-auto [&_.katex-display]:py-1.5 [&_.katex]:text-[1.02em]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeHighlight]}
        components={{
          h1: ({ children }) => (
            <h3 className="font-serif-title text-lg font-bold text-[var(--ink-primary)] mt-3 mb-1">
              {children}
            </h3>
          ),
          h2: ({ children }) => (
            <h4 className="font-serif-title text-base font-bold text-[var(--ink-primary)] mt-3 mb-1">
              {children}
            </h4>
          ),
          h3: ({ children }) => (
            <h5 className="font-serif-title text-[15px] font-bold text-[var(--ink-primary)] mt-2.5 mb-1">
              {children}
            </h5>
          ),
          p: ({ children }) => <p className="leading-relaxed my-1.5">{children}</p>,
          ul: ({ children }) => (
            <ul className="list-disc pl-5 space-y-1 my-1.5 marker:text-[var(--marigold-accent)]">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 space-y-1.5 my-1.5 marker:text-[var(--marigold-accent)] marker:font-semibold">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="pl-0.5 leading-relaxed">{children}</li>,
          strong: ({ children }) => (
            <strong className="font-semibold text-[var(--ink-primary)]">{children}</strong>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-2 pl-3.5 py-1 border-l-2 border-[var(--marigold-accent)] bg-[var(--marigold-light)]/50 text-[var(--ink-secondary)] rounded-r-sm">
              {children}
            </blockquote>
          ),
          table: ({ children }) => (
            <div className="my-3 overflow-x-auto rounded-sm border border-[var(--paper-border-strong)]">
              <table className="w-full text-xs sm:text-[13px] border-collapse text-left">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-[var(--paper-elevated)] text-[var(--ink-primary)] font-semibold">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="px-3 py-2 border-b border-[var(--paper-border-strong)] whitespace-nowrap">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-3 py-2 border-b border-[var(--paper-border)] align-top">
              {children}
            </td>
          ),
          tr: ({ children }) => (
            <tr className="last:[&_td]:border-b-0 even:bg-[var(--paper-bg)]/50">{children}</tr>
          ),
          hr: () => <hr className="my-3 border-[var(--paper-border)]" />,
          pre: ({ children }) => <CodeBlockWithCopy>{children}</CodeBlockWithCopy>,
          code: ({ className, children, ...props }) => {
            const isBlock = Boolean(className && className.includes('language-'));
            if (isBlock) {
              return (
                <code className={className} {...props}>
                  {children}
                </code>
              );
            }
            return (
              <code
                className="px-1.5 py-0.5 mx-0.5 rounded-sm bg-[var(--paper-elevated)] border border-[var(--paper-border)] font-mono-time text-[0.88em] text-[var(--ink-primary)]"
                {...props}
              >
                {children}
              </code>
            );
          },
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--marigold-accent)] underline underline-offset-2 hover:opacity-80"
            >
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};
